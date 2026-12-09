// Source-level service tests: no live database, network, or credentials.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const exception = status => class extends HttpError {
  constructor(message) { super(message, status); }
};
const decorator = () => () => {};
const nest = {
  Injectable: decorator,
  BadRequestException: exception(400),
  ForbiddenException: exception(403),
  NotFoundException: exception(404),
  ConflictException: exception(409),
  Body: decorator, Controller: decorator, Get: decorator,
  Param: decorator, Patch: decorator, Req: decorator,
};
function load(source, dependencies) {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
    },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(
    name => dependencies[name] ?? {}, mod, mod.exports,
  );
  return mod.exports;
}
const { HotelService } = load(read('core/hotel.service.ts'), { '@nestjs/common': nest });
const { AdminHousekeepingController } = load(read('modules/admin/housekeeping.controller.ts'), {
  '@nestjs/common': nest,
  '@nestjs/swagger': { ApiBearerAuth: decorator, ApiOperation: decorator, ApiTags: decorator },
  '../../common/auth/auth.guard': { Roles: (...roles) => (target, key) => {
    if (key) target[key].permittedRoles = roles;
    else target.permittedRoles = roles;
  } },
  '../../core/hotel.service': { HotelService },
});
const statuses = ['DIRTY', 'CLEAN', 'INSPECTED'];
const roles = ['HOUSEKEEPING', 'MANAGER', 'ADMIN', 'RECEPTIONIST', 'CUSTOMER', 'UNKNOWN'];
function setup(status, { concurrent = false } = {}) {
  const room = { id: 'room-204', number: '204', cleaningStatus: status, updatedAt: new Date('2026-12-09T00:00:00Z') };
  const writes = [];
  const audit = [];
  const tx = {
    physicalRoom: {
      updateMany: async query => {
        writes.push(query);
        assert.deepEqual(query.where, { id: room.id, cleaningStatus: status, updatedAt: room.updatedAt });
        if (concurrent) return { count: 0 };
        room.cleaningStatus = query.data.cleaningStatus;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...room }),
    },
    auditLog: { create: async query => audit.push(query.data) },
  };
  const service = new HotelService({ $transaction: async run => run(tx) });
  service.physicalRoom = async () => ({ ...room });
  return { service, room, writes, audit };
}
function expected(role, from, to) {
  if (!['ADMIN', 'MANAGER', 'HOUSEKEEPING'].includes(role)) return 403;
  if (!['DIRTY:CLEAN', 'CLEAN:INSPECTED', 'CLEAN:DIRTY', 'INSPECTED:DIRTY'].includes(`${from}:${to}`)) return 409;
  if (role === 'HOUSEKEEPING' && from === 'CLEAN') return 403;
  return 200;
}
for (const role of roles) {
  test(`${role}: all nine state transitions`, async () => {
    for (const from of statuses) {
      for (const to of statuses) {
        const { service, room, writes, audit } = setup(from);
        const run = () => service.updateCleaning('204', { status: to, expectedStatus: from }, 'staff-id', role);
        const code = expected(role, from, to);
        if (code === 200) {
          const result = await run();
          assert.equal(result.cleaningStatus, to);
          assert.equal(writes.length, 1);
          assert.deepEqual(audit, [{ actorId: 'staff-id', operation: 'HOUSEKEEPING_STATUS', entity: 'PhysicalRoom', entityId: 'room-204', detail: { from, to, actorRole: role } }]);
        } else {
          await assert.rejects(run, error => error.status === code, `${role}: ${from} → ${to}`);
          assert.equal(room.cleaningStatus, from);
          assert.equal(writes.length, 0);
          assert.equal(audit.length, 0);
        }
      }
    }
  });
}
test('stale state and concurrent changes cannot write an audit entry', async () => {
  const stale = setup('INSPECTED');
  await assert.rejects(() => stale.service.updateCleaning('204', { status: 'DIRTY', expectedStatus: 'CLEAN' }, 'id', 'MANAGER'), error => error.status === 409);
  assert.equal(stale.writes.length, 0);
  const race = setup('CLEAN', { concurrent: true });
  await assert.rejects(() => race.service.updateCleaning('204', { status: 'INSPECTED', expectedStatus: 'CLEAN' }, 'id', 'MANAGER'), error => error.status === 409);
  assert.equal(race.audit.length, 0);
});
test('legacy payload without expectedStatus remains supported for valid transitions', async () => {
  const { service } = setup('DIRTY');
  const result = await service.updateCleaning('204', { status: 'CLEAN' }, 'staff-id', 'HOUSEKEEPING');
  assert.equal(result.cleaningStatus, 'CLEAN');
});
test('controller keeps board readable by reception and passes authenticated role to service', async () => {
  assert.deepEqual(AdminHousekeepingController.permittedRoles, ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING']);
  assert.deepEqual(AdminHousekeepingController.prototype.update.permittedRoles, ['ADMIN', 'MANAGER', 'HOUSEKEEPING']);
  const dto = { status: 'CLEAN', expectedStatus: 'DIRTY' };
  const controller = new AdminHousekeepingController({ updateCleaning: (...args) => args });
  assert.deepEqual(controller.update('204', dto, { user: { id: 'staff-id', role: 'HOUSEKEEPING' } }), ['204', dto, 'staff-id', 'HOUSEKEEPING']);
});
test('existing front desk readiness and dirty-on-checkout and transfer rules remain in place', () => {
  const booking = read('core/booking.service.ts');
  assert.match(booking, /current\.room\.cleaningStatus !== 'INSPECTED' \|\| !current\.room\.sellable/);
  const checkout = booking.slice(booking.indexOf('async checkOut('), booking.indexOf('async noShow('));
  assert.match(checkout, /status: 'CHECKED_OUT'/);
  assert.match(checkout, /cleaningStatus: 'DIRTY'/);
  assert.match(booking, /if \(current\.status === 'CHECKED_IN'\) \{\s*await tx\.physicalRoom\.update\(\{ where: \{ id: current\.roomId \}, data: \{ cleaningStatus: 'DIRTY' \}/);
  assert.match(read('core/contracts.ts'), /class PatchPhysicalRoomDto \{[^}]*sellable\?: boolean;\s*\}/);
});

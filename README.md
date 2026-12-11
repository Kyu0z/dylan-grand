<div align="center">
  <img src="docs/readme/hero.png" alt="Dylan Grand Hotel — Hotel Reservation & Property Management System" width="100%" />
  <br/><br/>
  <a href="https://dylan-grand.vercel.app"><img alt="Visit Customer Website" src="https://img.shields.io/badge/Customer_Web-Visit_website-19352A?style=for-the-badge" /></a>
  <a href="https://dylan-grand-admin.vercel.app"><img alt="Visit Admin Portal" src="https://img.shields.io/badge/Admin_Portal-Visit_dashboard-BBA57F?style=for-the-badge" /></a>
  <br/><br/>
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-0891B2?style=flat-square&logo=tailwindcss&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-E0234E?style=flat-square&logo=nestjs&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white" />
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-010101?style=flat-square&logo=socketdotio&logoColor=white" />
  <img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?style=flat-square&logo=pnpm&logoColor=white" />
  <br/>
  <sub>Full-stack Development · Hotel Operations · Business Engineering · Zero-cost Infrastructure</sub>
</div>

## 01. Project Overview

**Dylan Grand Hotel** is a full-stack hotel reservation and property management system (PMS) that connects a customer-facing booking website with the internal operations of a hotel.

Inspired by **British Heritage Luxury**, the project combines an editorial hospitality experience with structured operational workflows, financial consistency, and role-based administration.

The system covers the entire guest journey: room discovery, availability, pricing, reservations, online payments, check-in, in-house services, check-out, housekeeping, verified guest reviews, and business reporting. Its purpose is not simply to create and display booking records, but to connect these activities through shared business rules and a centralized data model.

| Application | Responsibility |
| --- | --- |
| **Customer Web** | Room discovery, direct booking, payments, and personal reservations |
| **Admin Portal** | Hotel operations, inventory, pricing, finance, staff, and reporting |
| **Backend API** | Centralized business rules, security, persistence, and external integrations |

## 02. Live Applications

| Application | Access |
| --- | --- |
| Customer Website | [dylan-grand.vercel.app](https://dylan-grand.vercel.app) |
| Administration Portal | [dylan-grand-admin.vercel.app](https://dylan-grand-admin.vercel.app) |
| Backend API | [REST API base URL](https://dylan-grand-api.onrender.com/api/v1) |
| API Documentation | [Swagger / OpenAPI](https://dylan-grand-api.onrender.com/api/docs) (when enabled) |

### Manager Access

Use the following account to explore the administration portal and its operational workflows within the Manager permission scope.

| Credential | Value |
| --- | --- |
| Email | `duykhaidevfe@gmail.com` |
| Password | `duykhaidevfe@190701` |
| Role | `MANAGER` |

> [!NOTE]
> This account is intended for system evaluation. Manager access can modify operational data. Use only test data and avoid disruptive actions against shared records.

### Important: First-request Cold Start

> [!IMPORTANT]
> Dylan Grand Hotel follows a **Zero Cost Infrastructure** approach for development and evaluation. Its NestJS backend runs on Render's free compute plan, which spins down after 15 minutes without incoming traffic.
>
> When visiting either application after an idle period, allow approximately **one minute** for the first API request to wake the backend. Once the service is running, subsequent requests do not incur that cold-start delay while it remains active. Normal network, database, and application response times still apply.
>
> This is a hosting-plan characteristic, rather than the normal processing time of the application. See [Render Free Instance Documentation](https://render.com/docs/free) for details.

## Contents

- [Technology Stack](#03-technology-stack)
- [System Architecture](#04-system-architecture)
- [Customer Website](#05-customer-website)
- [Administration Portal](#06-administration-portal)
- [Design System](#07-design-system)
- [Backend & Business Engineering](#08-backend--business-engineering)
- [End-to-End Business Workflow](#09-end-to-end-business-workflow)
- [Project Structure](#10-project-structure)
- [Zero Cost Infrastructure](#11-zero-cost-infrastructure)
- [Quality Assurance](#12-quality-assurance)
- [The Dylan Concierge](#13-the-dylan-concierge)
- [Author](#14-author)

## 03. Technology Stack

| Layer | Technologies | Purpose |
| --- | --- | --- |
| Customer Web | Next.js, React, TypeScript | Customer-facing application, routing and rendering |
| Admin Portal | React, Vite, TypeScript | Operational single-page application |
| User Interface | Tailwind CSS, shared UI components, Motion | Styling, themes, responsive layouts and transitions |
| Client Data & Forms | TanStack Query, React Hook Form | Server-state management and form handling |
| Backend | Node.js, NestJS, REST API | Modular business services and API orchestration |
| Database | PostgreSQL, Prisma ORM, PostgreSQL driver adapter | Relational data, migrations and transactions |
| Authentication | JWT, scrypt, Google Identity | Customer and staff identity management |
| Authorization | RBAC, guards, ownership validation | Module, action and data access control |
| Real-time | Socket.IO, PostgreSQL LISTEN/NOTIFY | Operational events and synchronization |
| API Documentation | Swagger / OpenAPI | API reference and endpoint testing |
| Payments | VNPAY Sandbox | Online payment verification, reconciliation and refunds |
| Email | Gmail API, OAuth 2.0 | Account and transaction-related emails |
| Media | Cloudinary | Image storage and delivery |
| Development | pnpm Workspaces, Git, GitHub, GitHub Actions | Monorepo, version control and CI |
| Deployment | Vercel, Render, Neon | Frontend, backend and cloud database hosting |

## 04. System Architecture

The applications share one NestJS backend organized as a **modular monolith**. The backend is the authoritative source for availability, pricing, booking transitions, financial records and permissions. The frontends consume the API rather than independently implementing business decisions.

```mermaid
flowchart TD
    W["Customer Web · Next.js · Vercel"] -->|REST API| A["NestJS API · Render"]
    M["Admin Portal · React / Vite · Vercel"] -->|REST API| A
    A --> B["Core Business Services"]
    B --> I["Inventory & Pricing"]
    B --> R["Reservations & Front Desk"]
    B --> F["Payments & Refunds"]
    B --> O["Housekeeping · Guests · Staff · Reports"]
    I --> D["PostgreSQL · Prisma · Neon"]
    R --> D
    F --> D
    O --> D
    D -->|Database events| E["LISTEN/NOTIFY · Socket.IO"]
    E -->|Real-time updates| M
    A <-->|Payment requests / IPN| V["VNPAY Sandbox"]
    A --> G["Gmail API"]
    A --> C["Cloudinary"]
    A --> T["Google Identity"]
```

## 05. Customer Website

The customer experience is designed around a direct booking funnel, combining luxury editorial presentation with transparent room information and reservation management.

<div align="center">
  <img src="docs/readme/web-experiences.webp" alt="Dylan Grand Hotel experiences page" width="100%" />
  <sub>Customer Website — Experiences (captured from the Vietnamese interface)</sub>
</div>

### Home & Hotel Introduction

- Brand introduction, hotel philosophy, hospitality experience and featured rooms.
- Hotel amenities, services, offers, frequently asked questions and navigation to booking.
- Editorial presentation with responsive layouts and bilingual content.

### Rooms & Suites

- Browse public room categories and view detailed room information.
- Room galleries, capacity, floor area, bed configuration, views and amenities.
- Base-rate display, saved rooms and navigation to availability search.

### Availability & Room Search

- Search by check-in date, check-out date and guest count.
- Validate capacity and continuous room availability across the requested stay.
- Exclude conflicting reservations, unavailable inventory and maintenance blocks.
- Display applicable pricing and available room categories.

### Reservation & Booking

- Multi-step booking journey with room selection, stay dates and guest details.
- Flexible and Non-refundable rate plans, nightly price breakdowns, extra services and promotion codes.
- Review totals, accept booking policies and select an eligible initial payment option.
- Temporary inventory hold during payment and server-side confirmation of eligible bookings.
- Guest booking without mandatory account registration, with private lookup credentials.

### Rate Plans & Payment Options

| Rate Plan | Commercial Rules |
| --- | --- |
| **Flexible** | First-night deposit or full initial payment; remaining balance payable at check-out under the applicable policy. Free cancellation at least 48 hours before scheduled check-in; eligible late cancellation before check-in retains the first-night fee. |
| **Non-refundable** | Discounted room rate with full initial payment and restricted refunds under the applicable policy. |

Historical reservations retain their accepted pricing and policy snapshots. Ordinary customer cancellation is restricted once the scheduled check-in time has been reached under the newer policy. Valid exceptional refunds, such as duplicate charges or overpayments, are handled separately.

### Online Payment

- Backend-generated VNPAY Sandbox payment requests and gateway redirects.
- Server-side payment verification, successful/failed transaction handling and reservation confirmation.
- Payment return experience, booking hold expiry and confirmation emails.
- Payment amounts are determined by the backend, not by client-supplied values.

### My Reservations

- Personal reservation history, status filters, loading skeletons and load-more pagination.
- Booking lifecycle, stay details, payment information and outstanding balance.
- Reservation lookup using booking code and private lookup token.
- Cancellation quotation and eligible cancellation workflow.
- Verified reviews after completed stays, with access to submitted reviews and hotel responses.

### Experiences & Services

- Browse hospitality services such as afternoon tea, breakfast, wellness and airport transfers.
- Service details, prices, units and booking integration.
- Verified public guest reviews and hotel responses.
- Saved rooms and contact inquiry form.

### Customer Authentication & Account

- Email registration, login, logout and Google customer authentication integration.
- Forgot-password and email-based password reset flows.
- Personal account information and protected customer reservation history.
- Ownership validation for access to private booking data.

### Policies & Shared Experience

- Booking policy, terms and conditions, privacy policy and cookie policy pages.
- English/Vietnamese localization, dark/light themes and responsive desktop, tablet and mobile layouts.
- Custom select controls, date pickers, image galleries, scrollbars and floating controls.
- API-driven toast notifications, loading states, empty states and error handling.

## 06. Administration Portal

The administration portal provides **14 business modules**, structured around the tasks of hotel managers, receptionists, housekeeping staff and administrators.

<div align="center">
  <img src="docs/readme/admin-inventory.webp" alt="Hotel inventory calendar with room statuses by date" width="100%" />
  <sub>Admin Portal — Inventory Calendar (Vietnamese interface, earlier toolbar layout)</sub>
</div>

### AD-01 — Overview

- Operational indicators, room status summaries and arrival, in-house and departure information.
- Visibility into outstanding operational tasks and changes across relevant modules.

### AD-02 — Hotel Content

- Manage bilingual hotel information, address, email, phone number, descriptions and check-in/check-out times.
- Review guest contact inquiries and mark them as handled.

### AD-03 — Room Types

- Create and edit room categories, bilingual descriptions, capacity, floor area, beds, views and amenities.
- Configure base rates, upload and preview room images, manage public visibility and inspect associated physical-room counts.
- Collection Atelier layout and grouped Room Atelier Editor form.

### AD-04 — Physical Rooms

- Create physical rooms, organize them by floor and associate them with room categories.
- Inspect housekeeping status and manage whether rooms are available for sale.
- Floor Key Rack layout for room-oriented administration.

### AD-05 — Inventory Calendar

- Calendar matrix showing availability, reserved rooms, occupied rooms, maintenance and cleaning status as applicable.
- Search by room, navigate dates and switch between 7-day and 14-day views.
- Create and remove maintenance blocks; Date Cockpit toolbar with the existing inventory matrix retained.

### AD-06 — Rates & Pricing

- Manage base rates, weekday/weekend pricing, daily overrides and special rate periods.
- View fixed Flexible and Non-refundable rate-plan definitions.
- Calculate nightly pricing and preserve accepted historical rates through snapshots.

### AD-07 — Reservations

- Search and filter reservations, inspect guest details, stay dates, room categories and allocated rooms.
- Review booking status, rate plan, initial payment choice, financial information and eligible reservation actions.
- Support front-desk reservation workflows within the permitted role scope.

### AD-08 — Front Desk

A master-detail operational workspace organized around four reservation queues:

| Workspace | Responsibility |
| --- | --- |
| **Arrivals** | Scheduled arrivals and bookings requiring arrival or no-show handling |
| **Upcoming** | Future confirmed reservations and preparation |
| **In-house** | Guests currently staying at the hotel |
| **Departures** | Guests scheduled to check out |

- Physical-room allocation, check-in and check-out with payment and room-readiness validation.
- Arrival updates, expected arrival times, late arrival, paid arrival-hold deadlines and manually confirmed no-shows.
- Room transfers and stay extensions, subject to inventory and pricing validation.
- Early check-out, in-house service orders, folio adjustments and settlement of outstanding balances.
- Release eligible inventory and mark rooms as requiring cleaning after check-out.

### AD-09 — Payments & Refunds

- Booking-level balances, online payment orders, payment reconciliation and manual payment recording.
- Transaction ledger, refund requests, eligible refund amounts and financial adjustments.
- Track uncertain or exceptional gateway results for review rather than treating them as confirmed financial transactions.

### AD-10 — Housekeeping

- Room-cleaning queues and status filters, with counts for dirty, clean and inspected rooms.
- Housekeeping staff can record completed cleaning; authorized managers/administrators can inspect clean rooms or request re-cleaning.
- Role-controlled transitions and synchronization with front-desk room readiness.

```mermaid
flowchart LR
    D[DIRTY] -->|Cleaning completed| C[CLEAN]
    C -->|Authorized inspection| I[INSPECTED]
    C -->|Re-cleaning requested| D
    I -->|Check-out / cleaning required| D
```

### AD-11 — Guests & Reviews

- Guest directory, contact information, booking history, completed stays and booked-night statistics.
- Guest Relationship Workspace with profile, reservation and review information.
- Review responses and public visibility moderation for verified stays.

### AD-12 — Promotions & Services

- **Promotions:** create, edit and delete eligible promotion records; configure discount percentages, validity periods, usage limits and active status.
- **Extra services:** manage bilingual content, descriptions, imagery, pricing, units and service availability.
- Voucher & Service Menu design with dedicated editors and synchronized customer-facing catalog data.

### AD-13 — Staff & Roles

- Staff invitation, activation by email, invitation resend and staff account management.
- Change roles, lock/unlock accounts and invalidate relevant staff sessions.
- Role Portrait workspace and role-scoped staff management.

| Role | Responsibility |
| --- | --- |
| `ADMIN` | System-wide administration and highest management scope |
| `MANAGER` | Hotel management, financial oversight and permitted staff administration |
| `RECEPTIONIST` | Front-desk operations, reservations and permitted payment actions |
| `HOUSEKEEPING` | Room-cleaning operations within assigned permissions |

Frontend navigation, protected routes, backend guards and service-level checks work together. Managers cannot create administrators or elevate their own authority through the client.

### AD-14 — Reports & Analytics

- Date-range reporting for available room nights, booked room nights and booking occupancy.
- Booked room revenue, net payments and no-show charges.
- ADR (Average Daily Rate) and RevPAR (Revenue per Available Room).
- Grand Performance Folio design, separating room performance from cash-flow indicators.

Booked room revenue is not the same as accounting-recognized revenue or collected cash. Net payments represent recorded receipts less refunds by transaction date; no-show charges use their own reporting basis.

<div align="center">
  <img src="docs/readme/admin-reports-design.png" alt="Grand Performance Folio reporting design" width="100%" />
  <sub>Grand Performance Folio — approved design preview with illustrative reporting data</sub>
</div>

## 07. Design System

The interface follows a task-oriented approach: transactional data uses tables, time-based inventory uses a matrix, room catalogs use visual collections, and operational workflows use master-detail workspaces. The design language combines Forest Green, Champagne Gold and Ivory.

| Module | Design Concept |
| --- | --- |
| Hotel Content | Property Passport |
| Room Types | Collection Atelier |
| Physical Rooms | Floor Key Rack |
| Inventory Calendar toolbar | Date Cockpit |
| Front Desk | Operational Workspace |
| Guests & Reviews | Guest Relationship Workspace |
| Promotions & Services | Voucher & Service Menu |
| Staff & Roles | Role Portrait |
| Reports & Analytics | Grand Performance Folio |

Shared UI foundations include bilingual labels, dark/light themes, custom dialogs, select controls, date pickers, image upload and preview, toast notifications, skeleton states, sticky table headers, Signature Ledger pagination and role-based navigation. The customer website is responsive across device sizes; the admin interface prioritizes desktop and laptop workflows.

## 08. Backend & Business Engineering

### Inventory & Concurrency

The availability engine evaluates room inventory across the entire requested interval. Check-out is exclusive, so a reservation occupying `[checkIn, checkOut)` does not consume the check-out night's inventory. PostgreSQL transactions, advisory transaction locks and validation are used to control competing booking requests. Pending payment holds expire and release eligible inventory.

### Pricing & Historical Integrity

The pricing engine combines nightly rates, rate plans, promotions and extra services. Booking-level pricing and policy snapshots preserve the financial terms accepted at reservation time, even when later policies or catalog prices change. Monetary values are represented as integer VND amounts.

### Booking Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CONFIRMED: Eligible payment verified
    PENDING --> EXPIRED: Hold expires
    PENDING --> CANCELLED: Eligible cancellation
    CONFIRMED --> CANCELLED: Eligible cancellation
    CONFIRMED --> NO_SHOW: Authorized confirmation after deadline
    CONFIRMED --> CHECKED_IN: Check-in conditions satisfied
    CHECKED_IN --> CHECKED_OUT: Settlement and check-out
```

The state transitions shown are the primary business paths, subject to validation and policy conditions. A pending payment hold and a paid reservation's arrival hold are distinct concepts. Under the applicable policy, a Flexible no-show retains guaranteed room nights rather than automatically retaining every payment; non-refundable terms and exceptional refunds are handled separately.

### Payment Engineering

- VNPAY IPN verification, secure hash and amount validation, and transaction-reference checking.
- Idempotent booking requests and financial transaction handling.
- Duplicate callback protection and separate handling of genuine duplicate payments.
- Late payment handling without automatically restoring an expired reservation.
- Refund limits, refund request lifecycle, reconciliation and transaction ledger records.
- Folio adjustments and audit records for traceability.

### Authentication & Security

- Password hashing using scrypt, JWT validation and customer/staff authentication flows.
- Role-based authorization, protected resources and customer data ownership checks.
- Staff session invalidation, purpose-specific email activation/reset tokens and account-state validation.
- DTO validation, centralized error handling and audit logging.

### Real-time & Background Processing

PostgreSQL triggers and LISTEN/NOTIFY support event-driven updates through Socket.IO. Admin events, per-user notification read state, staff presence and REST fallback help keep operational screens synchronized. Background maintenance handles expired booking holds, eligible no-show notifications and transaction-related email processing while the backend is running.

### Email Integration

Gmail API and OAuth 2.0 support booking confirmations, password resets, staff invitations, account activation, password-change notices and refund notifications in the supported flows. Email delivery state is tracked to reduce uncontrolled duplicate sends. Background processing on free hosting remains subject to service uptime.

## 09. End-to-End Business Workflow

```mermaid
flowchart LR
    A[Room discovery] --> B[Availability & pricing]
    B --> C[Reservation & payment]
    C --> D[Confirmed booking]
    D --> E[Check-in]
    E --> F[In-house services]
    F --> G[Settlement & check-out]
    G --> H[Housekeeping]
    G --> I[Verified guest review]
    C --> J[Financial ledger]
    G --> J
    J --> K[Business reporting]
```

For example, when a receptionist completes a valid check-out, the reservation moves to its completed state, eligible inventory is released, the room requires cleaning, the guest becomes eligible to submit a verified review, and relevant operational and reporting data can be refreshed. This illustrates how multiple modules share one business lifecycle rather than acting as isolated CRUD screens.

## 10. Project Structure

The project is organized as a pnpm monorepo, allowing shared types, validation, UI and API client code while retaining independent application builds and deployments.

```text
dylan-grand/
├── apps/
│   ├── web/           # Next.js customer website
│   ├── admin/         # React + Vite administration portal
│   └── api/           # NestJS REST API and Prisma schema
├── shared workspace packages
│   ├── @dylan/ui
│   ├── @dylan/types
│   ├── @dylan/validation
│   └── @dylan/api-client
└── pnpm workspace configuration
```

The shared package group above represents logical workspace package names rather than exact directory paths.

### Local Development & Build Checks

Run the commands from the repository root after configuring the application environment variables and database connection. Keep secrets in local environment files, not in version control.

```bash
pnpm install
pnpm --filter @dylan/api db:generate
```

Start the applications in separate terminals:

```bash
pnpm --filter @dylan/api dev     # http://localhost:4000
pnpm --filter @dylan/web dev     # http://localhost:3000
pnpm --filter @dylan/admin dev   # http://localhost:5173
```

Before deployment:

```bash
pnpm --filter @dylan/api lint
pnpm --filter @dylan/api typecheck
pnpm --filter @dylan/api build
pnpm --filter @dylan/web lint
pnpm --filter @dylan/web typecheck
pnpm --filter @dylan/web build
pnpm --filter @dylan/admin lint
pnpm --filter @dylan/admin typecheck
pnpm --filter @dylan/admin build
```

## 11. Zero Cost Infrastructure

The project's infrastructure strategy is to minimize recurring costs during development, evaluation and testing while retaining a realistic separation of frontend, backend, database and integrations.

| Service | Infrastructure |
| --- | --- |
| Customer Website | Vercel Hobby |
| Admin Portal | Vercel Hobby |
| Backend API | Render Free |
| PostgreSQL Database | Neon Free |
| Image Delivery | Cloudinary |
| Email Delivery | Gmail API |
| Online Payments | VNPAY Sandbox |
| Continuous Integration | GitHub Actions |

**Target recurring infrastructure cost: zero, within applicable free-tier quotas and terms.** Cold starts, service limits, external API quotas and resource constraints remain part of the architecture trade-offs. Commercial operation and continuous service availability would require a separate infrastructure and compliance assessment.

## 12. Quality Assurance

The project evolved iteratively from product foundation and branding through core booking implementation, payment integration, hotel operations, design refinement and access control.

The next focus is validating cross-module consistency and edge cases rather than merely checking individual screens.

| Test Area | Representative Cases |
| --- | --- |
| Booking & Inventory | Overlapping stays, last-room concurrency, expired holds and maintenance conflicts |
| Pricing & Policies | Nightly rates, discounts, policy snapshots and cancellation boundaries |
| Payment & Refund | Invalid IPN signatures, mismatched amounts, duplicate callbacks and uncertain refunds |
| Front Desk | Arrival holds, late arrivals, no-show eligibility, room transfers, extensions and early check-out |
| Housekeeping | Cleaning, inspection, re-cleaning and room readiness |
| Security | Staff role restrictions, revoked sessions and customer booking ownership |
| UI & Regression | Localization, themes, responsive behavior and shared components |
| End-to-End | Customer booking through settlement, housekeeping, review and reporting |

VNPAY remains in Sandbox mode. The core application and agreed design scope are implemented; complete deployment verification, regression testing and user acceptance testing are ongoing. This is a single-property system, not a multi-property PMS or a full accounting platform.

## 13. The Dylan Concierge

**Status: Integration and testing in progress.**

The next customer experience extension is a business-aware AI concierge, delivered through a dedicated Concierge Side Panel. The architecture is designed to reuse the existing backend instead of duplicating business rules inside an AI model.

| Area | Approach |
| --- | --- |
| AI capability | Level 3 — Business-aware AI |
| Integration | Vercel AI SDK 6, NestJS, GroqCloud Free Tier |
| Interaction | Streaming, function calling and structured UI components |
| Business tools | Read-only room catalog, availability, quotes, services and policies |
| Private data | Authenticated reservation and balance workflows outside the AI provider |
| Resilience | Quota controls and direct non-AI fallback actions |

The concierge does not create or cancel bookings, initiate payments or perform refunds autonomously. The core reservation workflow remains independent of AI availability. Provider setup and live integration tests are not yet confirmed.

## 14. Author

**Duy Khai — Dylan (kyu)**  
Full-stack Developer

Business Analysis · Frontend Engineering · Backend Engineering · Product Design · System Integration

---

<div align="center">
  <strong>DYLAN GRAND HOTEL</strong><br/>
  <em>Thoughtfully designed. Carefully engineered.</em><br/>
  <sub>From customer experience to hotel operations.</sub>
</div>

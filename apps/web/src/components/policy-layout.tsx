'use client';
import Link from 'next/link';
import { useI18n } from '@/components/language-provider';
import { policies } from '@/lib/policies';
export function PolicyLayout({ policy }: { policy: string }) {
  const { locale } = useI18n(); const i = locale === 'vi' ? 1 : 0;
  const content = policies[policy];
  return <section className="container-site py-16 md:py-24"><header className="mx-auto max-w-4xl text-center"><p className="eyebrow">DYLAN GRAND HOTEL · POLICY V1.1</p><h1 className="font-display mt-6 text-4xl leading-tight md:text-6xl">{content.title[i]}</h1><p className="body-copy mt-5">{content.intro[i]}</p></header><div className="mx-auto mt-12 grid max-w-5xl gap-8 lg:grid-cols-[220px_1fr]"><nav className="self-start border border-line p-5 grid gap-4 text-sm lg:sticky lg:top-32" aria-label={i ? 'Nội dung' : 'Contents'}>{content.sections.map((s, j) => <a key={j} href={`#policy-${j}`} className="hover:underline">{s.heading[i]}</a>)}</nav><article className="grid gap-6 min-w-0">{content.sections.map((s, j) => <section key={j} id={`policy-${j}`} className="scroll-mt-36 border-b border-line pb-6"><p className="eyebrow">{String(j + 1).padStart(2, '0')}</p><h2 className="font-display mt-2 text-2xl md:text-3xl">{s.heading[i]}</h2><p className="body-copy mt-3">{s.body[i]}</p></section>)}<p className="body-copy text-sm">{i ? 'Bản mô phỏng cá nhân, chưa phải điều khoản thương mại.' : 'Personal demonstration; not commercial legal terms.'}</p><div className="flex flex-wrap gap-4"><Link className="underline" href="/booking-policy">{i ? 'Chính sách đặt phòng' : 'Booking policy'}</Link><Link className="underline" href="/experiences#contact">{i ? 'Liên hệ' : 'Contact us'}</Link></div></article></div></section>;
}

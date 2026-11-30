'use client';

import Link from 'next/link';
import { useI18n } from '@/components/language-provider';

export default function NotFound() {
  const { locale } = useI18n();
  const vi = locale === 'vi';
  return (
    <section className="container-site py-24 text-center md:py-32">
      <p className="eyebrow text-forest">404</p>
      <h1 className="section-heading mt-5">{vi ? 'Không tìm thấy trang.' : 'Page not found.'}</h1>
      <p className="body-copy mx-auto mt-5 max-w-xl">
        {vi ? 'Trang bạn yêu cầu không tồn tại hoặc không còn khả dụng.' : 'The page you requested does not exist or is no longer available.'}
      </p>
      <Link className="btn-primary mt-8" href="/">{vi ? 'VỀ TRANG CHỦ' : 'BACK TO THE HOTEL'}</Link>
    </section>
  );
}

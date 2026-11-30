'use client';
import type { ReactNode } from 'react';
import { useI18n } from './language-provider';

export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`dgh-skeleton ${className}`} />;
}
export function LoadingRegion({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { locale } = useI18n();
  return <div className={className} role="status" aria-busy="true" aria-label={locale === 'vi' ? 'Đang tải dữ liệu' : 'Loading data'}><div aria-hidden="true" className="contents">{children}</div></div>;
}
const lines = (widths: string[]) => widths.map((w, i) => <Skeleton key={i} className={`h-3 ${w}`} />);
export function RoomSkeleton({ variant = 'card', count = 3 }: { variant?: 'card' | 'showcase' | 'saved' | 'availability'; count?: number }) {
  return <LoadingRegion className={variant === 'availability' ? 'grid gap-7 my-7' : `grid gap-8 md:grid-cols-2 ${variant === 'card' ? 'xl:grid-cols-3' : 'lg:grid-cols-3'}`}>
    {Array.from({ length: count }, (_, i) => <article key={i} className={`min-w-0 overflow-hidden ${variant === 'saved' ? '' : 'border border-line bg-paper'} ${variant === 'availability' ? 'grid md:grid-cols-[minmax(0,43fr)_minmax(0,57fr)]' : ''} ${variant === 'showcase' && i > 0 ? i === 1 ? 'hidden md:block' : 'hidden lg:block' : ''}`}>
      <div className="relative"><Skeleton className={variant === 'availability' ? 'h-full min-h-[280px] w-full' : 'aspect-[4/3] w-full'} />{(variant === 'card' || variant === 'showcase') && <Skeleton className="absolute right-5 top-5 h-11 w-11 rounded-full" />}</div>
      <div className={`grid content-start gap-4 ${variant === 'availability' ? 'p-7' : variant === 'saved' ? 'pt-4' : 'px-2 py-6'}`}>
        {variant !== 'saved' && <Skeleton className="h-3 w-1/3" />}
        <Skeleton className="h-9 w-3/4" />
        {variant !== 'saved' && <>{lines(['w-full', 'w-4/5'])}{variant === 'availability' && <Skeleton className="h-3 w-2/3" />}<div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-5"><div className="grid w-2/5 gap-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-5 w-full" /></div><Skeleton className="h-12 w-28" /></div></>}
        {variant === 'saved' && <Skeleton className="h-4 w-1/3" />}
      </div>
    </article>)}
  </LoadingRegion>;
}
export function ServiceSkeleton({ editorial = false }: { editorial?: boolean }) {
  return <LoadingRegion className={editorial ? 'mt-6 grid gap-4' : 'grid gap-8 md:grid-cols-2'}>
    {Array.from({ length: editorial ? 3 : 2 }, (_, i) => <article key={i} className="overflow-hidden border border-line bg-paper">
      {!editorial && <Skeleton className="aspect-[3/2] w-full" />}
      <div className="grid gap-4 p-6"><Skeleton className="h-3 w-1/4" /><Skeleton className="h-9 w-3/4" />{lines(['w-full', 'w-4/5'])}<div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4"><div className="grid w-2/5 gap-2"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-3 w-full" /></div><Skeleton className="h-12 w-32" /></div></div>
    </article>)}
  </LoadingRegion>;
}
export function ReviewSkeleton() {
  return <LoadingRegion className="grid gap-6 md:grid-cols-2">{[0, 1].map(i => <article key={i} className="grid gap-4 border border-line p-6"><Skeleton className="h-4 w-24" />{lines(['w-full', 'w-full', 'w-2/3'])}<Skeleton className="h-3 w-24" /></article>)}</LoadingRegion>;
}
export function ReservationSkeleton({ count = 2 }: { count?: number }) {
  return <LoadingRegion className="grid gap-5 mb-5">{Array.from({ length: count }, (_, i) => <article key={i} className="grid gap-4 border border-line bg-paper p-6"><div className="flex justify-between gap-4"><Skeleton className="h-3 w-32" /><Skeleton className="h-4 w-24" /></div><Skeleton className="h-10 w-3/4" />{lines(['w-1/2', 'w-1/3'])}<div className="flex justify-between items-end"><Skeleton className="h-5 w-28" /><Skeleton className="h-12 w-28" /></div></article>)}</LoadingRegion>;
}
export function RateSkeleton() {
  return <LoadingRegion className="mt-6 grid gap-4">{[0, 1].map(i => <div key={i} className="grid gap-4 border border-line bg-paper p-6"><div className="flex items-center gap-4"><Skeleton className="h-4 w-4 rounded-full" /><Skeleton className="h-9 w-1/2" /></div><Skeleton className="h-4 w-2/3" /><div className="grid grid-cols-2 gap-5 border-t border-line pt-4">{[0, 1, 2, 3].map(j => <div key={j} className="grid gap-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-4 w-full" /></div>)}</div><Skeleton className="h-4 w-3/4" /></div>)}</LoadingRegion>;
}
export function FormSkeleton({ fields = 3 }: { fields?: number }) {
  return <LoadingRegion className="grid gap-6"><Skeleton className="h-3 w-28" /><Skeleton className="h-12 w-3/4" /><Skeleton className="h-4 w-full" />{Array.from({ length: fields }, (_, i) => <div className="grid gap-3" key={i}><Skeleton className="h-3 w-24" /><Skeleton className="h-14 w-full" /></div>)}<Skeleton className="h-14 w-full" /></LoadingRegion>;
}
export function PriceSkeleton() {
  return <LoadingRegion className="grid gap-3 border-t border-line pt-4 mt-6">{[0, 1, 2, 3].map(i => <div key={i} className="flex justify-between gap-4"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-4 w-1/4" /></div>)}</LoadingRegion>;
}
export function BookingSkeleton() {
  return <section className="container-site py-24"><LoadingRegion className="grid gap-5 mb-12"><Skeleton className="h-3 w-32" /><Skeleton className="h-14 w-3/4 max-w-xl" /><Skeleton className="h-4 w-1/2" /></LoadingRegion><div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_370px]"><div><LoadingRegion className="grid grid-cols-4 gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-8 w-full" />)}</LoadingRegion><RateSkeleton /></div><aside className="border border-line bg-paper self-start"><LoadingRegion><Skeleton className="aspect-[16/10] w-full" /><div className="p-6 grid gap-4"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-10 w-3/4" />{lines(['w-full', 'w-2/3'])}</div></LoadingRegion><div className="px-6 pb-6"><PriceSkeleton /></div></aside></div></section>;
}

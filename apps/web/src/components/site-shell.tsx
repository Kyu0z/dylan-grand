'use client';
import { useLiveData, type Hotel } from '@/lib/live-data';
import { T, useI18n } from '@/components/language-provider';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import ConciergePanel from '@/components/concierge/concierge-panel';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { notify } from '@/lib/toast';
import { getCustomerAccount, getCustomerToken, refreshCustomerSession, signOutCustomer, type Account } from '@/lib/customer-auth';
const links = [
  ['/', 'THE HOTEL'],
  ['/rooms', 'ROOMS & SUITES'],
  ['/availability', 'AVAILABILITY'],
  ['/experiences', 'EXPERIENCES']
];
// Footer labels use sentence case independently of the uppercase header.
const footerLinks = [
  ['/', 'The hotel'],
  ['/rooms', 'Rooms & suites'],
  ['/availability', 'Availability'],
  ['/experiences', 'Experiences'],
];
// Public contact details retained from the approved footer. The live Hotel
// Information configuration takes precedence whenever a field is populated.
const footerContactDefaults = {
  address: 'Eynsham Park, Oxfordshire, OX29 6PN, England',
  email: 'hellodylangrand@gmail.com',
  phone: '+44 (0) 1993 685800',
};

export default function SiteShell({ children }: { children: ReactNode; }) {
  const { t, locale, setLocale } = useI18n();
  const hotel = useLiveData<Hotel>('/hotel');
  const footerContact = {
    address: hotel.data?.address?.trim() || footerContactDefaults.address,
    email: hotel.data?.email?.trim() || footerContactDefaults.email,
    phone: hotel.data?.phone?.trim() || footerContactDefaults.phone,
  };
  const footerPhoneHref = footerContact.phone
    .replace(/\(0\)/g, '')
    .replace(/[^+\d]/g, '');
  const path = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [utilityOpen, setUtilityOpen] = useState(false);
  const utilityRef = useRef<HTMLDivElement>(null);
  const utilityButtonRef = useRef<HTMLButtonElement>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const syncAccount = () => {
      const profile = getCustomerAccount();
      setAccount(profile);
      if (!profile) setProfileOpen(false);
    };
    const refresh = () => { syncAccount(); void refreshCustomerSession(); };
    refresh();
    const timer = window.setInterval(() => {
      syncAccount();
      window.dispatchEvent(new Event('dylan-storage'));
    }, 15_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('dylan-storage', syncAccount);
    window.addEventListener('storage', syncAccount);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('dylan-storage', syncAccount);
      window.removeEventListener('storage', syncAccount);
    };
  }, []);

  useEffect(() => {
    const rejected = (event: Event) => {
      const detail = (event as CustomEvent<{ token: string; path: string; status: number }>).detail;
      // A late response from a previous session must not log out a new user.
      if (!detail || detail.token !== getCustomerToken()) return;
      signOutCustomer();
      if ((detail.path === '/me/bookings' || detail.path.startsWith('/me/bookings?') || detail.path.startsWith('/me/bookings/')) && path === '/reservations') {
        notify('error', locale === 'vi' ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' : 'Your session has expired. Please sign in again.');
        router.replace('/account');
      }
    };
    window.addEventListener('dylan-session-rejected', rejected);
    return () => window.removeEventListener('dylan-session-rejected', rejected);
  }, [path, router, locale]);

  useEffect(() => {
    setMenu(false);
    setProfileOpen(false);
    setUtilityOpen(false);
  }, [path]);

  useEffect(() => {
    if (!profileOpen && !menu && !utilityOpen) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!profileRef.current?.contains(target)) setProfileOpen(false);
      if (!utilityRef.current?.contains(target)) setUtilityOpen(false);
      if (!mobileNavRef.current?.contains(target) && !mobileButtonRef.current?.contains(target) && !utilityRef.current?.contains(target)) {
        setMenu(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (utilityOpen) {
        setUtilityOpen(false);
        utilityButtonRef.current?.focus();
      } else if (profileOpen) {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      } else if (menu) {
        setMenu(false);
        mobileButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [profileOpen, menu, utilityOpen]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1280px)');
    const reset = () => {
      if (desktop.matches) {
        setMenu(false);
        setUtilityOpen(false);
      } else {
        setProfileOpen(false);
      }
    };
    desktop.addEventListener('change', reset);
    return () => desktop.removeEventListener('change', reset);
  }, []);

  const signOut = () => {
    signOutCustomer();
    notify('success', 'Signed out.');
    setProfileOpen(false);
    setMenu(false);
    setUtilityOpen(false);
  };
  const profileName = account?.name.trim() || account?.email || '';
  const initials = profileName.split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => Array.from(part)[0]).join('').toUpperCase();

  const [scroll, setScroll] = useState(0);
  const [theme, setTheme] = useState<'light' | 'night'>('light');
  useEffect(() => {
    const old = localStorage.getItem('dylan-theme');
    if (old === 'night') setTheme('night');
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('dylan-theme', theme);
  }, [theme]);
  useEffect(() => {
    const handler = () => setScroll(window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight));
    window.addEventListener('scroll', handler, { passive: true });
    return () => window.removeEventListener('scroll', handler);
  }, []);
  useEffect(() => {
    const elements = [...document.querySelectorAll<HTMLElement>('main > section:not(:first-child), main > div > section.section-pad')];
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.08 });
    for (const el of elements) {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.classList.add('scroll-reveal');
        observer.observe(el);
      }
    }
    return () => observer.disconnect();
  }, [path]);
  return <>
    <div className="border-b border-forest/10 bg-forest py-2 text-center text-[9px] font-medium tracking-[.22em] text-surface uppercase"><T>{"AN INTIMATE ESCAPE · INSPIRED BY THE ART OF SLOW LIVING"}</T></div>
    <header className="sticky top-0 z-50 border-b border-line bg-surface/95 backdrop-blur-xl">
      <div className="absolute left-0 top-0 h-[2px] bg-gold transition-[width]"
        style={{ width: `${scroll * 100}%` }}
      />
      <div className="container-site site-header-row flex h-[74px] items-center justify-between gap-2 sm:h-[88px] sm:gap-4">
        <Link href="/" className="site-brand-link" aria-label="Dylan Grand Hotel — Home">
          <span className="site-brand-horizontal" aria-hidden="true" />
        </Link>
        <nav aria-label={t("Main navigation")} className="site-header-public-nav hidden items-center xl:flex">
          {links.map(([href, label]) => <Link key={href}
            href={href}
            aria-current={path === href ? 'page' : undefined}
            className={`whitespace-nowrap text-[10px] font-semibold tracking-[.08em] transition-colors hover:text-gold ${path === href ? 'text-gold' : 'text-ink'}`}
          >
            {t(label)}
          </Link>)}
        </nav>
        <div className="site-header-utilities flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div
            className="language-switch"
            role="group"
            aria-label={locale === 'vi' ? 'Chọn ngôn ngữ' : 'Select language'}
          >
            <Icon name="globe" size={16} className="language-globe" />
            <div className="language-track" data-locale={locale}>
              <span className="language-slider" aria-hidden="true" />
              {(['en', 'vi'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setLocale(option)}
                  aria-pressed={locale === option}
                  lang={option}
                  className={`language-option ${locale === option ? 'language-option-active' : ''}`}
                >
                  {option.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <button type="button" onClick={() => setTheme(v => v === 'light' ? 'night' : 'light')}
            aria-label={t("Toggle color theme")}
            title={t("Toggle theme")}
            className="hidden h-10 w-10 place-items-center border border-line text-lg xl:grid"
          >
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={19} />
          </button>
          <div className="site-header-account hidden xl:block">
            {account ? (
              <div
                className="site-profile"
                ref={profileRef}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setProfileOpen(false);
                  }
                }}
              >
                <button
                  ref={profileButtonRef}
                  type="button"
                  className="site-profile-trigger"
                  aria-expanded={profileOpen}
                  aria-controls={profileOpen ? 'site-profile-menu' : undefined}
                  aria-label={t('Account menu')}
                  onClick={() => setProfileOpen((open) => !open)}
                >
                  <span className="site-profile-avatar" aria-hidden="true">{initials}</span>
                  <span className="site-profile-name" title={profileName}>{profileName}</span>
                  <Icon name="chevron-down" size={15} className="site-profile-chevron" />
                </button>
                {profileOpen && (
                  <div className="site-profile-menu" id="site-profile-menu">
                    <Link href="/reservations" aria-current={path === '/reservations' ? 'page' : undefined} onClick={() => setProfileOpen(false)}>
                      <Icon name="bed" size={19} />{t('My stays')}
                    </Link>
                    <Link href="/account" aria-current={path === '/account' ? 'page' : undefined} onClick={() => setProfileOpen(false)}>
                      <Icon name="user" size={19} />{t('Account')}
                    </Link>
                    <button type="button" className="site-profile-signout" onClick={signOut}>
                      <Icon name="log-out" size={19} />{t('Sign out')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link href="/account" className="site-header-signin" aria-current={path === '/account' ? 'page' : undefined}>
                {t('SIGN IN')}
              </Link>
            )}
          </div>
          <Link href="/availability" className="btn-primary hidden whitespace-nowrap lg:inline-flex"><T>{"BOOK A STAY"}</T><Icon name="arrow-up-right" size={14} className="shrink-0" /></Link>
          <button ref={mobileButtonRef} type="button" onClick={() => setMenu(!menu)}
            aria-expanded={menu}
            aria-label={t("Toggle navigation")}
            className="grid h-10 w-10 place-items-center border border-line text-xl xl:hidden"
          >
            <Icon name={menu ? 'close' : 'menu'} size={21} />
          </button>
        </div>
      </div>
      {menu && <nav ref={mobileNavRef} aria-label={t("Mobile navigation")}
        className="grid max-h-[calc(100dvh-110px)] gap-1 overflow-y-auto border-t border-line bg-paper px-6 py-5 xl:hidden"
      >
        {links.map(([href, label]) => <Link
          onClick={() => setMenu(false)}
          className="border-b border-line py-3 text-xs tracking-widest"
          href={href}
          key={href}
        >
          {t(label)}
        </Link>)}
      </nav>}
    </header>
    <main id="main-content">
      {children}
    </main>
    <footer className="site-footer">
      <div className="container-site">
        <div className="site-footer-grid">
          <div className="site-footer-brand">
            <Link href="/" className="site-footer-brand-link" aria-label="Dylan Grand Hotel — Home">
              <span className="site-brand-stacked" aria-hidden="true" />
            </Link>
            <p className="site-footer-tagline"><T>{"An intimate escape in southern England. Quietly extraordinary, effortlessly yours."}</T></p>
          </div>
          <div className="site-footer-column">
            <h3 className="site-footer-heading"><T>{"Explore"}</T></h3>
            <div className="site-footer-links">
              {footerLinks.map(([href, label]) => <Link href={href} key={href}>{t(label)}</Link>)}
            </div>
          </div>
          <div className="site-footer-column">
            <h3 className="site-footer-heading"><T>{"Your stay"}</T></h3>
            <div className="site-footer-links">
              <Link href="/booking"><T>{"Your reservation"}</T></Link>
              <Link href="/reservations"><T>{"Manage a booking"}</T></Link>
              <Link href="/account"><T>{"My account"}</T></Link>
            </div>
          </div>
          <div className="site-footer-column">
            <h3 className="site-footer-heading"><T>{"The location"}</T></h3>
            <div className="site-footer-links site-footer-contact">
              <address className="site-footer-address">{footerContact.address}</address>
              <a href={`mailto:${footerContact.email}`}>{footerContact.email}</a>
              <a href={`tel:${footerPhoneHref}`}>{footerContact.phone}</a>
              <Link href="/experiences#contact" className="site-footer-contact-link">
                {locale === 'vi' ? 'Liên hệ' : 'Contact us'}
                <Icon name="arrow-up-right" size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
        <div className="site-footer-legal">
          <div className="site-footer-legal-links">{[['/booking-policy', 'Booking & Cancellation Policy', 'Chính sách đặt phòng và hủy phòng'], ['/terms-and-conditions', 'Terms & Conditions', 'Điều khoản và điều kiện'], ['/privacy-policy', 'Privacy Policy', 'Chính sách bảo mật'], ['/cookie-policy', 'Cookie Policy', 'Chính sách cookie']].map(([href, en, vi]) => <Link key={href} href={href}>{locale === 'vi' ? vi : en}</Link>)}</div>
          <span>© {new Date().getFullYear()} <T>{"DYLAN GRAND HOTEL"}</T></span>
        </div>
      </div>
    </footer>
    <div className="site-floating-actions">
      <ConciergePanel />
      <div ref={utilityRef} className="site-utility-dock xl:hidden">
        {utilityOpen && (
          <div className="site-utility-panel" id="site-utility-panel">
            {account ? (
              <>
                <div className="site-mobile-profile">
                  <span className="site-profile-avatar" aria-hidden="true">{initials}</span>
                  <span className="truncate">{profileName}</span>
                </div>
                <Link href="/reservations" onClick={() => setUtilityOpen(false)}>
                  <Icon name="bed" size={19} />{t('My stays')}
                </Link>
                <Link href="/account" onClick={() => setUtilityOpen(false)}>
                  <Icon name="user" size={19} />{t('Account')}
                </Link>
                <button type="button" onClick={signOut}>
                  <Icon name="log-out" size={19} />{t('Sign out')}
                </button>
              </>
            ) : (
              <Link href="/account" onClick={() => setUtilityOpen(false)}>
                <Icon name="user" size={19} />{t('SIGN IN')}
              </Link>
            )}
            <button type="button" onClick={() => setTheme(value => value === 'light' ? 'night' : 'light')}>
              <Icon name={theme === 'light' ? 'moon' : 'sun'} size={19} />
              {theme === 'light' ? (locale === 'vi' ? 'Giao diện tối' : 'Dark mode') : (locale === 'vi' ? 'Giao diện sáng' : 'Light mode')}
            </button>
          </div>
        )}
        <button
          ref={utilityButtonRef}
          type="button"
          className="site-floating-button site-utility-trigger"
          aria-label={locale === 'vi' ? 'Tiện ích nhanh' : 'Quick actions'}
          aria-expanded={utilityOpen}
          aria-controls={utilityOpen ? 'site-utility-panel' : undefined}
          onClick={() => setUtilityOpen(open => !open)}
        >
          <Icon name={utilityOpen ? 'close' : 'more'} size={20} />
        </button>
      </div>
      <button type="button" className="site-floating-button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label={t('Back to top')}
      ><Icon name="arrow-up" size={19} /></button>
    </div>
  </>;
}

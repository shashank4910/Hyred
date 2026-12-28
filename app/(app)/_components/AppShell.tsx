'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  FileText, LogOut, Mail, Maximize2, Minimize2, Search, Settings, Shield, UserRound,
} from 'lucide-react';
import { dismissAllAppToasts } from '@/lib/toast-app';
import { usePreviewFocusMode, togglePreviewFocusMode } from '@/app/_components/ats-report/preview-focus';
import styles from './shell.module.css';

const NAV = [
  { href: '/ats-checker', label: 'ATS checker', icon: Search, group: 'Workspace' },
  { href: '/onboarding', label: 'My resume', icon: FileText, group: 'Workspace' },
  { href: '/resume-job-description-match', label: 'Job match', icon: FileText, group: 'Workspace' },
  { href: '/cover-letter', label: 'Cover letter', icon: Mail, group: 'Workspace' },
  { href: '/apply-profile', label: 'Apply profile', icon: UserRound, group: 'Account' },
  { href: '/settings', label: 'Settings', icon: Settings, group: 'Account' },
  { href: '/admin', label: 'Admin', icon: Shield, group: 'Account', admin: true },
] as const;

export function AppShell({ children, profile, isAdmin = false }: {
  children: React.ReactNode;
  profile: { email: string; full_name: string | null } | null;
  isAdmin?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const focus = usePreviewFocusMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const nav = NAV.filter((item) => !('admin' in item) || isAdmin);
  const active = nav.find((item) => pathname === item.href || pathname.startsWith(item.href + '/'));
  const initials = (profile?.full_name || profile?.email || 'Hyred')
    .split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  useEffect(() => {
    function close(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  async function logout() {
    dismissAllAppToasts();
    await fetch('/api/auth/signout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className={styles.frame}>
      {!focus && <aside className={styles.sidebar}>
        <Link href="/" className={styles.brand}><span aria-hidden>H</span>Hyred</Link>
        <nav aria-label="App" className={styles.nav}>
          {(['Workspace', 'Account'] as const).map((group) => (
            <div key={group} className={styles.group}>
              <div className={styles.groupLabel}>{group}</div>
              {nav.filter((item) => item.group === group).map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} aria-current={active?.href === href ? 'page' : undefined}
                  className={active?.href === href ? styles.active : styles.navLink}>
                  <Icon size={18} strokeWidth={1.7} aria-hidden />{label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </aside>}
      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <div className={styles.location}>
            <Link href="/" className={styles.mobileBrand}>Hyred</Link>
            <span className={styles.crumb}>Workspace</span>
            <span className={styles.slash} aria-hidden>/</span>
            <strong>{active?.label ?? 'Workspace'}</strong>
          </div>
          <div className={styles.tools}>
            {pathname.startsWith('/ats-checker') && (
              <button type="button" onClick={togglePreviewFocusMode} className={styles.focusButton}>
                {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                {focus ? 'Show menu' : 'Focus view'}
              </button>
            )}
            <div ref={menuRef} className={styles.account}>
              <button type="button" className={styles.accountButton} aria-label="Account menu"
                aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>{initials}</button>
              {menuOpen && <div className={styles.menu}>
                <p>{profile?.email}</p>
                <Link href="/settings" onClick={() => setMenuOpen(false)}><Settings size={16} />Settings</Link>
                <Link href="/apply-profile" onClick={() => setMenuOpen(false)}><UserRound size={16} />Apply profile</Link>
                <button type="button" onClick={logout}><LogOut size={16} />Log out</button>
              </div>}
            </div>
          </div>
        </header>
        {!focus && <nav className={styles.mobileNav} aria-label="Mobile app">
          {nav.map(({ href, label }) => <Link key={href} href={href}
            aria-current={active?.href === href ? 'page' : undefined}>{label}</Link>)}
        </nav>}
        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}

import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import {
  Activity, BriefcaseBusiness, ChevronRight, ClipboardList,
  Coins, Home, LogOut, Menu, Moon, PanelRightClose, PanelRightOpen,
  Search, Settings, ShieldCheck, Sun, Users, Wrench, X,
} from 'lucide-react'
import { supabase, supabaseConfigured } from '../services/supabase'
import type { Profile, UserRole } from '../types/repair'

const AccountsPage = lazy(() => import('./pages').then((pages) => ({ default: pages.AccountsPage })))
const ActivityPage = lazy(() => import('./pages').then((pages) => ({ default: pages.ActivityPage })))
const AdminsPage = lazy(() => import('./pages').then((pages) => ({ default: pages.AdminsPage })))
const DashboardPage = lazy(() => import('./pages').then((pages) => ({ default: pages.DashboardPage })))
const DevicesPage = lazy(() => import('./pages').then((pages) => ({ default: pages.DevicesPage })))
const EmployeesPage = lazy(() => import('./pages').then((pages) => ({ default: pages.EmployeesPage })))
const PaymentsPage = lazy(() => import('./pages').then((pages) => ({ default: pages.PaymentsPage })))
const SettingsPage = lazy(() => import('./pages').then((pages) => ({ default: pages.SettingsPage })))

type NavigationItem = { to: string; label: string; icon: typeof Home; roles: UserRole[]; end?: boolean }

const navItems: NavigationItem[] = [
  { to: '/', label: 'الرئيسية', icon: Home, roles: ['owner', 'admin', 'employee'], end: true },
  { to: '/devices', label: 'سجل الأجهزة', icon: ClipboardList, roles: ['owner', 'admin', 'employee'] },
  { to: '/employees', label: 'الموظفون', icon: Users, roles: ['owner', 'admin'] },
  { to: '/admins', label: 'المديرون', icon: ShieldCheck, roles: ['owner'] },
  { to: '/accounts', label: 'حسابات الموظفين', icon: Coins, roles: ['owner', 'admin'] },
  { to: '/payments', label: 'الدفعات', icon: BriefcaseBusiness, roles: ['owner', 'admin'] },
  { to: '/activity', label: 'سجل النشاط', icon: Activity, roles: ['owner'] },
  { to: '/settings', label: 'الإعدادات', icon: Settings, roles: ['owner'] },
  { to: '/account', label: 'حسابي', icon: Coins, roles: ['employee'] },
]

function storedTheme() {
  try { return localStorage.getItem('theme') === 'dark' } catch { return false }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileUnavailable, setProfileUnavailable] = useState(false)
  const [dark, setDark] = useState(storedTheme)
  const [passwordRecovery, setPasswordRecovery] = useState(false)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    try { localStorage.setItem('theme', dark ? 'dark' : 'light') } catch { /* Theme remains available for this session. */ }
  }, [dark])

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setAuthReady(true) }
    }).catch(() => { if (active) setAuthReady(true) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => { if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true); setSession(nextSession) })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user.id) {
      setProfile(null)
      setProfileLoading(false)
      setProfileUnavailable(false)
      return
    }
    let active = true
    setProfileLoading(true)
    setProfileUnavailable(false)
    supabase.from('profiles')
      .select('id,full_name,role,is_active,can_view_financials,can_manage_payments,can_change_employee_rates')
      .eq('id', session.user.id).maybeSingle()
      .then(async ({ data, error }) => {
        if (!active) return
        if (error || !data || !data.is_active) {
          setProfile(null)
          setProfileUnavailable(true)
        } else {
          setProfile(data as Profile)
        }
        setProfileLoading(false)
      })
    return () => { active = false }
  }, [session?.user.id])

  if (!supabaseConfigured || !supabase) return <SetupRequired />
  if (!authReady || profileLoading) return <AppLoading />
  if (!session) return <SignIn />
  if (passwordRecovery) return <PasswordReset onComplete={() => setPasswordRecovery(false)} />
  if (profileUnavailable || !profile) return <ProfileUnavailable onSignOut={() => { if (supabase) void supabase.auth.signOut() }} />
  return <MainShell profile={profile} dark={dark} onToggleTheme={() => setDark(!dark)} onSignOut={() => { if (supabase) void supabase.auth.signOut() }} />
}

function SetupRequired() {
  return <div className="gate-page"><section className="gate-card setup-card">
    <span className="gate-mark"><Wrench size={21} /></span><span className="section-kicker">إعداد النظام</span>
    <h1>اربط قاعدة بيانات المركز</h1>
    <p>يلزم إعداد مشروع Supabase وتشغيل ترحيلات قاعدة البيانات قبل تسجيل الدخول أو حفظ بيانات الأجهزة.</p>
    <div className="setup-steps"><span>عنوان مشروع Supabase</span><span>مفتاح Publishable للمشروع</span><span>ترحيلات قاعدة البيانات</span></div>
    <small>أضف الإعدادات إلى ملف <code>.env.local</code> ثم أعد تشغيل التطبيق.</small>
  </section></div>
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const authClient = supabase
    if (!authClient) return
    setBusy(true); setError('')
    if (email.trim().includes('@')) {
      const { error: signInError } = await authClient.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) setError('تعذر تسجيل الدخول. تحقق من البيانات أو تواصل مع مالك النظام.')
    } else {
      const { data, error: loginError } = await authClient.functions.invoke('username-login', { body: { username: email.trim(), password } })
      if (loginError || !data?.access_token || !data?.refresh_token) setError('تعذر تسجيل الدخول. تحقق من البيانات أو تواصل مع مالك النظام.')
      else {
        const { error: sessionError } = await authClient.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token })
        if (sessionError) setError('تعذر إنشاء جلسة الدخول. حاول مرة أخرى.')
      }
    }
    setBusy(false)
  }
  async function sendReset() {
    if (!supabase || !email.includes('@')) { setError('أدخل بريدك الإلكتروني أولًا لاستعادة كلمة المرور.'); return }
    setBusy(true); setError(''); setNotice('')
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (resetError) setError('تعذر إرسال رابط الاستعادة. تحقق من البريد وإعدادات إعادة التوجيه.')
    else setNotice('تم إرسال رابط تغيير كلمة المرور إلى بريدك الإلكتروني.')
    setBusy(false)
  }
  return <div className="gate-page"><section className="gate-card sign-in-card">
    <span className="gate-mark"><Wrench size={21} /></span><span className="section-kicker">نظام داخلي</span>
    <h1>تسجيل الدخول</h1><p>ادخل إلى مساحة عمل مركز صيانة الزيني بحسابك.</p>
    <form className="form-stack" onSubmit={submit}>
      <label>اسم الحساب أو البريد الإلكتروني<input required type="text" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>كلمة المرور<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-success" role="status">{notice}</div>}
      <button className="primary-button full-button" type="submit" disabled={busy}>{busy ? 'جارٍ التحقق…' : 'دخول'}</button>
      <button className="quiet-link" type="button" disabled={busy} onClick={()=>void sendReset()}>نسيت كلمة المرور؟</button>
    </form>
  </section></div>
}

function PasswordReset({onComplete}:{onComplete:()=>void}) {
  const [password,setPassword]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [success,setSuccess]=useState(false)
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!supabase)return;setBusy(true);setError('');const {error:updateError}=await supabase.auth.updateUser({password});if(updateError)setError('تعذر تحديث كلمة المرور. أعد فتح رابط الاستعادة وحاول مرة أخرى.');else setSuccess(true);setBusy(false)}
  return <div className="gate-page"><section className="gate-card sign-in-card"><span className="section-kicker">أمان الحساب</span><h1>تغيير كلمة المرور</h1>{success?<><p>تم تحديث كلمة المرور بنجاح.</p><button className="primary-button full-button" onClick={onComplete}>متابعة</button></>:<form className="form-stack" onSubmit={submit}><label>كلمة المرور الجديدة<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></label>{error&&<div className="form-error">{error}</div>}<button className="primary-button full-button" disabled={busy}>{busy?'جارٍ التحديث…':'حفظ كلمة المرور'}</button></form>}</section></div>
}

function ProfileUnavailable({ onSignOut }: { onSignOut: () => void }) {
  return <div className="gate-page"><section className="gate-card">
    <span className="gate-mark gate-mark-muted"><ShieldCheck size={21} /></span><h1>الحساب غير مفعّل</h1>
    <p>لا يوجد دور نشط مرتبط بهذا الحساب. اطلب من مالك النظام مراجعة صلاحيتك.</p>
    <button className="secondary-button full-button" onClick={onSignOut}><LogOut size={16} /> تسجيل الخروج</button>
  </section></div>
}

function AppLoading() {
  return <div className="gate-page"><div className="loading-orb" aria-label="جارٍ تحميل النظام" /></div>
}

function MainShell({ profile, dark, onToggleTheme, onSignOut }: { profile: Profile; dark: boolean; onToggleTheme: () => void; onSignOut: () => void }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchExpanded, setSearchExpanded] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const activeNav = navItems.find((item) => item.to === location.pathname && item.roles.includes(profile.role))
  const visibleItems = useMemo(() => navItems.filter((item) => item.roles.includes(profile.role)
    && (item.to !== '/employees' || profile.role === 'owner' || profile.role === 'admin')
    && (item.to !== '/accounts' || profile.role === 'owner' || profile.can_view_financials)
    && (item.to !== '/payments' || profile.role === 'owner' || profile.can_manage_payments)), [profile])

  useEffect(() => { setMobileOpen(false); setSearchExpanded(false) }, [location.pathname])
  const searchRef = useRef<HTMLInputElement>(null)
  const [searchParams] = useSearchParams()
  const [searchValue, setSearchValue] = useState(searchParams.get('q') ?? '')
  useEffect(() => setSearchValue(searchParams.get('q') ?? ''), [searchParams])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearchExpanded(false)
    navigate(`/devices${searchValue.trim() ? `?q=${encodeURIComponent(searchValue.trim())}` : ''}`)
  }
  function openSearch() {
    if (window.matchMedia('(max-width: 620px)').matches && !searchExpanded) {
      setSearchExpanded(true)
      window.setTimeout(() => searchRef.current?.focus(), 0)
    } else {
      navigate(`/devices${searchValue.trim() ? `?q=${encodeURIComponent(searchValue.trim())}` : ''}`)
    }
  }

  return <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
    {mobileOpen && <button className="mobile-scrim" aria-label="إغلاق القائمة" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar${mobileOpen ? ' mobile-open' : ''}`}>
      <div className="sidebar-brand"><span className="brand-mark"><Wrench size={19} /></span><span className="brand-copy"><b>ورشة</b><small>إدارة المركز</small></span><button className="mobile-close icon-control" aria-label="إغلاق القائمة" onClick={() => setMobileOpen(false)}><X size={18} /></button></div>
      <div className="branch-card"><span className="branch-mark">و</span><span className="branch-copy"><b>مركز صيانة الزيني</b><small>{profile.role === 'owner' ? 'المالك' : profile.role === 'admin' ? 'المدير' : 'الموظف'}</small></span><span className="branch-indicator" /></div>
      <div className="nav-caption">مساحة العمل</div>
      <nav className="side-navigation" aria-label="التنقل الرئيسي">{visibleItems.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} title={collapsed ? label : undefined} onClick={() => setMobileOpen(false)} className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}><Icon size={18} strokeWidth={1.8} /><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-note"><span className="note-icon"><ShieldCheck size={16} /></span><div><b>حساب آمن</b><p>تُحدّد صلاحياتك بحسب دورك في المركز.</p></div></div><div className="account-chip"><span className="account-avatar">{profile.full_name.slice(0, 1)}</span><span className="account-copy"><b>{profile.full_name}</b><small>{profile.role === 'owner' ? 'المالك' : profile.role === 'admin' ? 'المدير' : 'الموظف'}</small></span><button className="signout-icon" aria-label="تسجيل الخروج" title="تسجيل الخروج" onClick={onSignOut}><LogOut size={15} /></button></div></div>
      <button className="collapse-control" aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}<span>{collapsed ? 'توسيع القائمة' : 'طي القائمة'}</span></button>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="topbar-start"><button className="mobile-menu icon-control" aria-label="فتح القائمة" onClick={() => setMobileOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span>مركز صيانة الزيني</span><ChevronRight size={14} /><b>{activeNav?.label ?? 'مساحة العمل'}</b></div></div>
        <div className="topbar-actions"><form className={`global-search${searchExpanded ? ' search-expanded' : ''}`} role="search" onSubmit={submitSearch}><button type="button" aria-label={searchExpanded ? 'تنفيذ البحث' : 'فتح البحث'} onClick={openSearch}><Search size={16} /></button><input ref={searchRef} aria-label="ابحث برقم العملية أو العميل أو الموديل" placeholder="رقم العملية أو العميل أو الموديل" value={searchValue} onChange={(event) => setSearchValue(event.target.value)} /><kbd>⌕</kbd></form><span className="topbar-divider" /><button className="theme-control icon-control" onClick={onToggleTheme} aria-label={dark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'} title={dark ? 'الوضع الفاتح' : 'الوضع الداكن'}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button></div>
      </header>
      <div className="content-wrap"><Suspense fallback={<RouteLoading />}><Routes>
        <Route path="/" element={<DashboardPage profile={profile} />} />
        <Route path="/devices" element={<DevicesPage profile={profile} />} />
        <Route path="/employees" element={(profile.role === 'owner' || profile.role === 'admin') ? <EmployeesPage allowAccountManagement managerMode={profile.role === 'admin'} /> : <AccessDenied />} />
        <Route path="/admins" element={profile.role === 'owner' ? <AdminsPage /> : <AccessDenied />} />
        <Route path="/accounts" element={(profile.role === 'owner' || profile.can_view_financials) ? <AccountsPage profile={profile} /> : <AccessDenied />} />
        <Route path="/payments" element={(profile.role === 'owner' || profile.can_manage_payments) ? <PaymentsPage /> : <AccessDenied />} />
        <Route path="/activity" element={profile.role === 'owner' ? <ActivityPage /> : <AccessDenied />} />
        <Route path="/settings" element={profile.role === 'owner' ? <SettingsPage /> : <AccessDenied />} />
        <Route path="/account" element={profile.role === 'employee' ? <AccountsPage profile={profile} employeeSelf /> : <AccessDenied />} />
        <Route path="*" element={<AccessDenied />} />
      </Routes></Suspense></div>
    </main>
  </div>
}

function AccessDenied() {
  return <section className="surface empty-page"><div className="empty-state"><span className="empty-icon"><ShieldCheck size={21} /></span><h3>لا تملك صلاحية الوصول</h3><p>هذا القسم متاح لحسابات محددة في المركز.</p></div></section>
}

function RouteLoading() { return <div className="route-loading"><span className="loading-orb" /></div> }

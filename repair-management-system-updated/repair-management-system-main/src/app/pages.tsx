import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowDownLeft, Check, ChevronDown, ClipboardList, Coins,
  FilePlus2, Laptop, Plus, ShieldCheck, SlidersHorizontal, Users, Wrench, X,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import type {
  ActivityEntry, DeviceRecord, DeviceSummary, DeviceType, EmployeeAccount,
  EmployeePayment, EmployeeSummary, OwnerSummary, Profile,
} from '../types/repair'

const client = supabase!
const deviceName = (type: DeviceType) => type === 'screen' ? 'شاشة' : 'ريسيفر'
const money = (amount: number | null | undefined) => amount == null ? '—' : `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(amount)} ج.م`
const count = (value: number | null | undefined) => new Intl.NumberFormat('ar-EG').format(value ?? 0)
const dateTime = (value: string) => new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

function backendMessage(error: { message?: string } | null, fallback = 'تعذر تنفيذ العملية. تحقق من الاتصال ثم حاول مرة أخرى.') {
  const message = (error?.message ?? '').toLowerCase()
  if (message.includes('permission') || message.includes('42501') || message.includes('row-level security')) return 'لا يملك هذا الحساب صلاحية تنفيذ العملية.'
  if (message.includes('duplicate') || message.includes('already registered') || message.includes('unique')) return 'البريد الإلكتروني أو اسم الحساب مستخدم بالفعل.'
  if (message.includes('invalid') || message.includes('22023')) return 'تحقق من البيانات المدخلة ثم حاول مرة أخرى.'
  if (message.includes('jwt') || message.includes('auth')) return 'انتهت الجلسة. سجّل الدخول مرة أخرى.'
  return fallback
}

export function PageIntro({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-intro"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function MetricCard({ label, value, note, icon: Icon, tone = 'indigo' }: { label: string; value: string | number; note?: string; icon: typeof Wrench; tone?: string }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={18} strokeWidth={1.8} /></div><div className="metric-label">{label}</div><strong>{typeof value === 'number' ? count(value) : value}</strong>{note && <span className="metric-foot">{note}</span>}</article>
}

function MetricGrid({ items }: { items: Array<{ label: string; value: string | number; note?: string; icon: typeof Wrench; tone?: string }> }) {
  return <div className={`metric-grid metric-count-${Math.min(items.length, 4)}`}>{items.map((item) => <MetricCard key={item.label} {...item} />)}</div>
}

function Surface({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`surface ${className}`}>{children}</section>
}

function SurfaceHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="surface-heading"><div>{eyebrow && <span className="section-kicker">{eyebrow}</span>}<h2>{title}</h2></div>{action}</div>
}

function EmptyState({ icon: Icon = ClipboardList, title, description, action }: { icon?: typeof Wrench; title: string; description: string; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={21} strokeWidth={1.7} /></span><h3>{title}</h3><p>{description}</p>{action && <div className="empty-action">{action}</div>}</div>
}

function Feedback({ error, success }: { error?: string; success?: string }) {
  if (!error && !success) return null
  return <div className={error ? 'form-error' : 'form-success'} role={error ? 'alert' : 'status'}>{error || success}</div>
}

function LoadingRows() { return <div className="inline-loading"><span />جارٍ تحميل البيانات…</div> }

export function DashboardPage({ profile }: { profile: Profile }) {
  const [ownerSummary, setOwnerSummary] = useState<OwnerSummary | null>(null)
  const [deviceSummary, setDeviceSummary] = useState<DeviceSummary | null>(null)
  const [employeeSummary, setEmployeeSummary] = useState<EmployeeSummary | null>(null)
  const [myDevices, setMyDevices] = useState<DeviceRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true); setError('')
      if (profile.role === 'owner') {
        const { data, error: resultError } = await client.rpc('owner_dashboard_summary')
        if (!active) return
        if (resultError) setError(backendMessage(resultError))
        else setOwnerSummary(data as OwnerSummary)
      } else if (profile.role === 'admin') {
        const { data, error: resultError } = await client.rpc('device_summary', { p_employee_id: null, p_device_type: null })
        if (!active) return
        if (resultError) setError(backendMessage(resultError))
        else setDeviceSummary((Array.isArray(data) ? data[0] : data) as DeviceSummary)
      } else {
        const [{ data: account, error: accountError }, { data: devices, error: deviceError }] = await Promise.all([
          client.rpc('employee_financial_summary', { p_employee_id: profile.id }),
          client.rpc('list_devices', { p_employee_id: profile.id, p_device_type: null, p_search: null }),
        ])
        if (!active) return
        if (accountError || deviceError) setError(backendMessage(accountError ?? deviceError))
        else {
          setEmployeeSummary((Array.isArray(account) ? account[0] : account) as EmployeeSummary ?? null)
          setMyDevices((devices ?? []) as DeviceRecord[])
        }
      }
      if (active) setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [profile.id, profile.role])

  const employeeMetrics = employeeSummary ? [
    { label: 'الأجهزة المسجلة', value: employeeSummary.device_count, icon: ClipboardList, tone: 'indigo' },
    { label: 'الشاشات', value: employeeSummary.screen_count, icon: Laptop, tone: 'sand' },
    { label: 'الريسيفرات', value: employeeSummary.receiver_count, icon: Wrench, tone: 'sage' },
    { label: 'إجمالي مستحقاتي', value: money(employeeSummary.employee_entitlement), icon: Coins, tone: 'sage' },
    { label: 'المدفوع', value: money(employeeSummary.paid), icon: Check, tone: 'indigo' },
    { label: 'المتبقي', value: money(employeeSummary.outstanding), icon: ArrowDownLeft, tone: 'plum' },
  ] : []

  return <>
    <PageIntro eyebrow={profile.role === 'owner' ? 'لوحة المالك' : profile.role === 'admin' ? 'لوحة المدير' : 'مساحة الموظف'} title={`مرحبًا، ${profile.full_name}`} description="ملخص الحسابات والأجهزة المرتبطة بصلاحية حسابك." />
    {loading ? <LoadingRows /> : error ? <Feedback error={error} /> : profile.role === 'owner' && ownerSummary ? <>
      <MetricGrid items={[
        { label: 'إجمالي الأجهزة', value: ownerSummary.device_count, icon: ClipboardList, tone: 'indigo' },
        { label: 'الشاشات', value: ownerSummary.screen_count, icon: Laptop, tone: 'sand' },
        { label: 'الريسيفرات', value: ownerSummary.receiver_count, icon: Wrench, tone: 'sage' },
        { label: 'مستحقات الموظفين', value: money(ownerSummary.total_entitlement), icon: Users, tone: 'sage' },
        { label: 'الدفعات المصروفة', value: money(ownerSummary.total_paid), icon: Check, tone: 'indigo' },
        { label: 'المتبقي للموظفين', value: money(ownerSummary.outstanding), icon: ArrowDownLeft, tone: 'sand' },
        { label: 'الأجهزة المشطوبة', value: ownerSummary.written_off_count, icon: X, tone: 'plum' },
        { label: 'الموظفون', value: ownerSummary.employee_count, icon: Users, tone: 'indigo' },
        { label: 'المديرون', value: ownerSummary.admin_count, icon: ShieldCheck, tone: 'sage' },
      ]} />
      <Surface className="dashboard-callout"><div className="callout-copy"><span className="section-kicker">إدارة المركز</span><h2>كل رقم هنا محسوب من السجلات المعتمدة.</h2><p>راجع الأجهزة أو حسابات الموظفين أو الدفعات من القائمة الجانبية.</p></div><Link className="quiet-link" to="/devices">فتح سجل الأجهزة <ArrowDownLeft size={15} /></Link></Surface>
    </> : profile.role === 'admin' && deviceSummary ? <>
      <MetricGrid items={[
        { label: 'إجمالي الأجهزة', value: deviceSummary.device_count, icon: ClipboardList, tone: 'indigo' },
        { label: 'الشاشات', value: deviceSummary.screen_count, icon: Laptop, tone: 'sand' },
        { label: 'الريسيفرات', value: deviceSummary.receiver_count, icon: Wrench, tone: 'sage' },
        { label: 'بانتظار تحديد السعر', value: deviceSummary.awaiting_cost_count, icon: Coins, tone: 'plum' },
      ]} />
      <Surface className="dashboard-callout"><div className="callout-copy"><span className="section-kicker">إدارة الأجهزة</span><h2>راجع الأجهزة وحدّد السعر من سجل الأجهزة.</h2><p>الإجماليات المالية تظهر وفق الصلاحيات التي منحها المالك.</p></div><Link className="quiet-link" to="/devices">فتح سجل الأجهزة <ArrowDownLeft size={15} /></Link></Surface>
    </> : profile.role === 'employee' && employeeSummary ? <>
      <MetricGrid items={employeeMetrics} />
      <Surface className="list-surface"><SurfaceHeading eyebrow="سجل حسابي" title="أحدث الأجهزة المسجلة" action={<NavLink className="quiet-link" to="/devices">عرض كل أجهزتي <ArrowDownLeft size={15} /></NavLink>} />
        {myDevices.length ? <DeviceTable devices={myDevices.slice(0, 5)} profile={profile} /> : <EmptyState title="لا توجد أجهزة مسجلة" description="الأجهزة التي تسجلها ستظهر هنا وفي حسابك." action={<Link className="secondary-button" to="/devices">فتح سجل الأجهزة</Link>} />}
      </Surface>
    </> : <EmptyState title="لا توجد بيانات للحساب" description="تعذر تحميل الملخص المالي لهذا الحساب." />}
  </>
}

export function DevicesPage({ profile }: { profile: Profile }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const employeeFilter = searchParams.get('employee') ?? ''
  const typeFilter = searchParams.get('type') ?? ''
  const [devices, setDevices] = useState<DeviceRecord[]>([])
  const [summary, setSummary] = useState<DeviceSummary | null>(null)
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<'new' | DeviceRecord | null>(null)
  const canManageDevices = profile.role === 'owner' || profile.role === 'admin'
  const canRegister = profile.role === 'owner' || profile.role === 'employee'

  async function load() {
    setLoading(true); setError('')
    const [{ data, error: listError }, { data: totals, error: totalsError }] = await Promise.all([
      client.rpc('list_devices', { p_employee_id: employeeFilter || null, p_device_type: typeFilter || null, p_search: query || null }),
      client.rpc('device_summary', { p_employee_id: employeeFilter || null, p_device_type: typeFilter || null }),
    ])
    if (listError || totalsError) setError(backendMessage(listError ?? totalsError))
    else { setDevices((data ?? []) as DeviceRecord[]); setSummary((Array.isArray(totals) ? totals[0] : totals) as DeviceSummary) }
    setLoading(false)
  }

  useEffect(() => { void load() }, [query, employeeFilter, typeFilter, profile.id])
  useEffect(() => {
    if (!canManageDevices) return
    client.from('profiles').select('id,full_name').eq('role','employee').eq('is_active',true).order('full_name')
      .then(({ data }) => setEmployees((data ?? []).map((person) => ({ id: person.id, name: person.full_name }))))
  }, [canManageDevices])

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value); else next.delete(key)
    setSearchParams(next)
  }
  async function saveCost(device: DeviceRecord, value: string) {
    if (value.trim() === '00' && !window.confirm(`سيتم شطب العملية ${device.operation_number} واستبعادها من الحسابات. هل تريد المتابعة؟`)) return
    if (value.trim() === '' && device.cost !== null && !window.confirm('سيُمسح السعر وتعود العملية إلى انتظار تحديد السعر. هل تريد المتابعة؟')) return
    const { error: saveError } = await client.rpc('set_device_cost', { p_device_id: device.id, p_cost_input: value })
    if (saveError) { setError(backendMessage(saveError)); return }
    setNotice(value.trim() === '00' ? 'تم شطب الجهاز واستبعاده من الحسابات.' : 'تم تحديث السعر.')
    await load()
  }
  async function deleteDevice(device:DeviceRecord) {
    if(!window.confirm(`سيتم حذف الجهاز ${device.operation_number} نهائيًا. هل تريد المتابعة؟`)) return
    const {error:deleteError}=await client.rpc('delete_device_record',{p_device_id:device.id})
    if(deleteError){setError(backendMessage(deleteError));return}
    setNotice('تم حذف الجهاز.');setDialog(null);await load()
  }
  async function saveDetails(values: DeviceEditValues) {
    const { error: saveError } = await client.rpc('update_device_details', {
      p_device_id: values.id, p_device_type: values.device_type, p_customer_name: values.customer_name,
      p_model_name: values.model_name, p_screen_size: values.screen_size, p_fault_description: values.fault_description,
    })
    if (saveError) { setError(backendMessage(saveError)); return false }
    setNotice('تم تحديث بيانات الجهاز.'); setDialog(null); await load(); return true
  }
  async function register(values: DeviceFormValues) {
    const { data, error: insertError } = await client.from('devices').insert({
      employee_profile_id: profile.role === 'employee' ? profile.id : values.employee_profile_id,
      device_type: values.device_type, customer_name: values.customer_name, model_name: values.model_name,
      screen_size: values.device_type === 'screen' ? values.screen_size : null, fault_description: values.fault_description,
    }).select('operation_number').single()
    if (insertError) { setError(backendMessage(insertError)); return false }
    setNotice(`تم تسجيل الجهاز. رقم العملية ${data.operation_number}`)
    setDialog(null); await load(); return true
  }

  const pageAction = canRegister && <button className="primary-button" onClick={() => setDialog('new')}><Plus size={17} /> تسجيل جهاز</button>
  return <>
    <PageIntro eyebrow={profile.role === 'employee' ? 'أجهزتي' : 'إدارة الأجهزة'} title={profile.role === 'employee' ? 'الأجهزة المسجلة' : 'سجل الأجهزة'} description={profile.role === 'employee' ? 'سجّل جهازًا جديدًا وراجع السعر الذي حدده المدير.' : 'راجع بيانات التسجيل وحدد السعر أو اشطب العملية من الحسابات.'} action={pageAction} />
    <Feedback error={error} success={notice} />
    <div className="metric-grid metric-count-3 device-metrics">{[
      { label: 'إجمالي الأجهزة', value: summary?.device_count ?? 0, icon: ClipboardList, tone: 'indigo' },
      { label: 'الشاشات', value: summary?.screen_count ?? 0, icon: Laptop, tone: 'sand' },
      { label: 'الريسيفرات', value: summary?.receiver_count ?? 0, icon: Wrench, tone: 'sage' },
    ].map((metric) => <MetricCard key={metric.label} {...metric} />)}</div>
    <Surface className="list-surface device-list-surface">
      <SurfaceHeading eyebrow="السجل" title={`${count(summary?.device_count ?? devices.length)} جهاز`} action={<span className="table-tools-icon"><SlidersHorizontal size={16} /></span>} />
      <div className="filter-bar">
        {canManageDevices && <label>الموظف<select value={employeeFilter} onChange={(event) => updateFilter('employee',event.target.value)}><option value="">جميع الموظفين</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select><ChevronDown size={14} /></label>}
        <label>نوع الجهاز<select value={typeFilter} onChange={(event) => updateFilter('type',event.target.value)}><option value="">كل الأنواع</option><option value="screen">شاشة</option><option value="receiver">ريسيفر</option></select><ChevronDown size={14} /></label>
        {query && <button className="clear-filter" onClick={() => updateFilter('q','')}>مسح البحث <X size={14} /></button>}
      </div>
      {loading ? <LoadingRows /> : error ? <EmptyState title="تعذر تحميل سجل الأجهزة" description={error} /> : devices.length ? <>
        <DeviceTable devices={devices} profile={profile} onSaveCost={saveCost} onEdit={(device) => setDialog(device)} />
        <div className="table-total"><span>إجمالي الأسعار المعتمدة</span><strong>{summary?.total_cost === null ? 'غير متاح لهذه الصلاحية' : money(summary?.total_cost)}</strong></div>
      </> : <EmptyState title={query ? 'لا توجد نتائج مطابقة' : 'لا توجد أجهزة مسجلة'} description={query ? 'جرّب رقم العملية أو اسم العميل أو موديل الجهاز.' : 'ستظهر الأجهزة بعد تسجيلها من حساب الموظف.'} action={canRegister && <button className="secondary-button" onClick={() => setDialog('new')}><Plus size={16} /> تسجيل جهاز</button>} />}
    </Surface>
    {dialog === 'new' && <DeviceRegistrationDialog employees={employees} profile={profile} onClose={() => setDialog(null)} onSubmit={register} />}
    {dialog && dialog !== 'new' && <DeviceEditDialog device={dialog} onClose={() => setDialog(null)} onSubmit={saveDetails} onDelete={deleteDevice} />}
  </>
}

function DeviceTable({ devices, profile, onSaveCost, onEdit }: { devices: DeviceRecord[]; profile: Profile; onSaveCost?: (device: DeviceRecord, value: string) => Promise<void>; onEdit?: (device: DeviceRecord) => void }) {
  return <div className="table-scroll"><table className="orders-table devices-table"><thead><tr><th>رقم العملية</th><th>اسم العميل</th><th>موديل الجهاز</th><th>الحجم</th><th>السعر</th>{onEdit && <th>البيانات</th>}</tr></thead><tbody>
    {devices.map((device) => <tr key={device.id} className={device.is_written_off ? 'written-off-row' : ''}>
      <td><b className="order-ref">{device.operation_number}</b><small className="cell-subtitle">{dateTime(device.registered_at)}</small>{device.is_written_off && <span className="written-off-tag">مشطوب</span>}</td>
      <td><span className="customer-name">{device.customer_name}</span><small className="cell-subtitle">{deviceName(device.device_type)}</small></td>
      <td>{device.model_name}<small className="cell-subtitle">{device.fault_description}</small></td>
      <td>{device.device_type === 'screen' ? device.screen_size : '—'}</td>
      <td>{onSaveCost && (profile.role === 'owner' || profile.role === 'admin')
        ? <DeviceCostEditor device={device} onSave={onSaveCost} />
        : device.is_written_off ? <span className="written-off-tag">مشطوب</span>
          : device.cost === null ? <span className="awaiting-cost">بانتظار تحديد السعر</span>
            : <span className="cost-readonly">{money(device.cost)}</span>}</td>
      {onEdit && <td><button className="row-edit" onClick={() => onEdit(device)}>تعديل البيانات</button></td>}
    </tr>)}
  </tbody></table></div>
}

function DeviceCostEditor({ device, onSave }: { device: DeviceRecord; onSave: (device: DeviceRecord, value: string) => Promise<void> }) {
  const initial = device.is_written_off ? '00' : device.financials_visible ? device.cost?.toString() ?? '' : ''
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => setValue(device.is_written_off ? '00' : device.financials_visible ? device.cost?.toString() ?? '' : ''), [device.cost, device.is_written_off, device.financials_visible])
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); await onSave(device,value); setBusy(false) }
  return <form className="cost-editor" onSubmit={submit}><input aria-label={`السعر للعملية ${device.operation_number}`} inputMode="decimal" value={value} placeholder={device.financials_visible ? '—' : 'تحديد السعر'} onChange={(event) => setValue(event.target.value)} /><button disabled={busy} aria-label={`حفظ سعر العملية ${device.operation_number}`} type="submit">{busy ? '…' : 'حفظ'}</button></form>
}

type DeviceFormValues = { employee_profile_id: string; device_type: DeviceType; customer_name: string; model_name: string; screen_size: string; fault_description: string }
type DeviceEditValues = Omit<DeviceFormValues,'employee_profile_id'> & { id: string }

function DeviceRegistrationDialog({ employees, profile, onClose, onSubmit }: { employees: Array<{ id: string; name: string }>; profile: Profile; onClose: () => void; onSubmit: (values: DeviceFormValues) => Promise<boolean> }) {
  const [values, setValues] = useState<DeviceFormValues>({ employee_profile_id: employees[0]?.id ?? '', device_type: 'screen', customer_name: '', model_name: '', screen_size: '', fault_description: '' })
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  function change<K extends keyof DeviceFormValues>(key: K, value: DeviceFormValues[K]) { setValues((current) => ({ ...current, [key]: value })) }
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(''); const ok=await onSubmit(values); if (!ok) setError('راجع البيانات والصلاحيات، ثم حاول مرة أخرى.'); setBusy(false) }
  return <Dialog title="تسجيل جهاز" subtitle="تُنشأ العملية وتاريخ تسجيلها تلقائيًا عند الحفظ." onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <div className="device-type-switch" role="group" aria-label="نوع الجهاز"><button type="button" className={values.device_type==='screen'?'active':''} onClick={()=>change('device_type','screen')}>شاشة</button><button type="button" className={values.device_type==='receiver'?'active':''} onClick={()=>change('device_type','receiver')}>ريسيفر</button></div>
      <label>اسم العميل<input required minLength={2} maxLength={160} value={values.customer_name} onChange={(event) => change('customer_name',event.target.value)} /></label>
      <label>{values.device_type==='screen'?'العلامة التجارية':'موديل الجهاز'}<input required maxLength={160} list={values.device_type==='screen'?'screen-brands':undefined} value={values.model_name} onChange={(event) => change('model_name',event.target.value)} />{values.device_type==='screen'&&<datalist id="screen-brands">{['Samsung','LG','Toshiba','Sharp','Sony','TCL','Hisense','Unionaire','Fresh','JAC','Philips','Panasonic'].map(x=><option key={x} value={x}/>)}</datalist>}</label>
      {values.device_type === 'screen' && <label>حجم الشاشة<input required maxLength={40} list="screen-sizes" value={values.screen_size} onChange={(event) => change('screen_size',event.target.value)} /><datalist id="screen-sizes">{[24,28,32,39,40,42,43,48,49,50,55,58,60,65].map(x=><option key={x} value={`${x} بوصة`}/>)}</datalist></label>}
      <label>العطل<input required maxLength={2000} list={values.device_type==='screen'?'screen-faults':'receiver-faults'} value={values.fault_description} onChange={(event)=>change('fault_description',event.target.value)}/><datalist id="screen-faults">{['بانل','بوردة','باور','إضاءة'].map(x=><option key={x} value={x}/>)}</datalist><datalist id="receiver-faults">{['إشارة','باور','فلاش'].map(x=><option key={x} value={x}/>)}</datalist></label>
      {profile.role === 'owner' && <label>الموظف المسجل<select required value={values.employee_profile_id} onChange={(event) => change('employee_profile_id',event.target.value)}><option value="">اختر الموظف</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
      <Feedback error={error} /><div className="dialog-actions"><button className="primary-button" disabled={busy || (profile.role==='owner' && !values.employee_profile_id)} type="submit">{busy ? 'جارٍ الحفظ…' : 'حفظ الجهاز'}</button><button className="cancel-button" type="button" onClick={onClose}>إلغاء</button></div>
    </form>
  </Dialog>
}

function DeviceEditDialog({ device, onClose, onSubmit, onDelete }: { device: DeviceRecord; onClose: () => void; onSubmit: (values: DeviceEditValues) => Promise<boolean>; onDelete: (device:DeviceRecord)=>Promise<void> }) {
  const [values,setValues]=useState<DeviceEditValues>({id:device.id,device_type:device.device_type,customer_name:device.customer_name,model_name:device.model_name,screen_size:device.screen_size??'',fault_description:device.fault_description})
  const [busy,setBusy]=useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); const ok=await onSubmit(values); if (!ok) setBusy(false) }
  return <Dialog title="تعديل بيانات الجهاز" subtitle={device.operation_number} onClose={onClose}><form className="form-stack" onSubmit={submit}>
    <div className="device-type-switch" role="group" aria-label="نوع الجهاز"><button type="button" className={values.device_type==='screen'?'active':''} onClick={()=>setValues({...values,device_type:'screen'})}>شاشة</button><button type="button" className={values.device_type==='receiver'?'active':''} onClick={()=>setValues({...values,device_type:'receiver',screen_size:''})}>ريسيفر</button></div>
    <label>اسم العميل<input required minLength={2} maxLength={160} value={values.customer_name} onChange={(event)=>setValues({...values,customer_name:event.target.value})} /></label>
    <label>{values.device_type==='screen'?'العلامة التجارية':'موديل الجهاز'}<input required maxLength={160} list={values.device_type==='screen'?'edit-screen-brands':undefined} value={values.model_name} onChange={(event)=>setValues({...values,model_name:event.target.value})} />{values.device_type==='screen'&&<datalist id="edit-screen-brands">{['Samsung','LG','Toshiba','Sharp','Sony','TCL','Hisense','Unionaire','Fresh','JAC','Philips','Panasonic'].map(x=><option key={x} value={x}/>)}</datalist>}</label>
    {values.device_type==='screen' && <label>حجم الشاشة<input required maxLength={40} list="edit-screen-sizes" value={values.screen_size} onChange={(event)=>setValues({...values,screen_size:event.target.value})} /><datalist id="edit-screen-sizes">{[24,28,32,39,40,42,43,48,49,50,55,58,60,65].map(x=><option key={x} value={`${x} بوصة`}/>)}</datalist></label>}
    <label>العطل<input required maxLength={2000} list={values.device_type==='screen'?'edit-screen-faults':'edit-receiver-faults'} value={values.fault_description} onChange={(event)=>setValues({...values,fault_description:event.target.value})}/><datalist id="edit-screen-faults">{['بانل','بوردة','باور','إضاءة'].map(x=><option key={x} value={x}/>)}</datalist><datalist id="edit-receiver-faults">{['إشارة','باور','فلاش'].map(x=><option key={x} value={x}/>)}</datalist></label>
    <div className="dialog-actions"><button className="primary-button" disabled={busy} type="submit">{busy?'جارٍ الحفظ…':'حفظ التعديلات'}</button><button className="cancel-button" type="button" onClick={onClose}>إلغاء</button><button className="danger-button" type="button" onClick={()=>void onDelete(device)}>{device.device_type==='screen'?'حذف الشاشة':'حذف الريسيفر'}</button></div>
  </form></Dialog>
}

function Dialog({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { function onKey(event: KeyboardEvent) { if(event.key==='Escape') onClose() }; window.addEventListener('keydown',onKey); return ()=>window.removeEventListener('keydown',onKey) },[onClose])
  return <div className="dialog-backdrop" onMouseDown={(event)=>{if(event.currentTarget===event.target)onClose()}}><section className="repair-dialog" role="dialog" aria-modal="true" aria-label={title}><div className="dialog-heading"><span className="dialog-mark"><FilePlus2 size={18} /></span><button className="icon-control" aria-label="إغلاق" onClick={onClose}><X size={18} /></button></div><h2>{title}</h2><p className="dialog-description">{subtitle}</p>{children}</section></div>
}

export function EmployeesPage({allowAccountManagement=true,managerMode=false}:{allowAccountManagement?:boolean;managerMode?:boolean}={}) {
  const [employees,setEmployees]=useState<EmployeeAccount[]>([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [creating,setCreating]=useState(false)
  const [renaming,setRenaming]=useState<{id:string;full_name:string}|null>(null)
  async function load() {
    setLoading(true);setError('')
    const {data,error:accountError}=await client.rpc('list_employee_accounts')
    if(accountError)setError(backendMessage(accountError))
    else setEmployees((data??[]) as EmployeeAccount[])
    setLoading(false)
  }
  useEffect(()=>{void load()},[])
  async function setActive(employee:EmployeeAccount) {
    const action=employee.is_active?'تعطيل':'تفعيل'
    if(!window.confirm(`هل تريد ${action} حساب ${employee.full_name}؟`))return
    const {error:updateError}=await client.from('profiles').update({is_active:!employee.is_active}).eq('id',employee.id)
    if(updateError)setError(backendMessage(updateError));else {setNotice(`تم ${action} الحساب.`);await load()}
  }
  return <>
    <PageIntro eyebrow="إدارة الحسابات" title="الموظفون" description={allowAccountManagement?"أضف حسابات الموظفين وتابع حالة كل حساب.":"راجع حسابات فريق العمل."} action={allowAccountManagement&&<button className="primary-button" onClick={()=>setCreating(true)}><Plus size={17}/> إضافة حساب جديد</button>} />
    <Feedback error={error} success={notice}/>
    <Surface className="list-surface"><SurfaceHeading eyebrow="الفريق" title={`${count(employees.length)} موظف`} />
      {loading?<LoadingRows/>:employees.length?<div className="table-scroll"><table className="orders-table account-table"><thead><tr><th>الموظف</th><th>الحالة</th>{allowAccountManagement&&!managerMode&&<th>الحساب</th>}</tr></thead><tbody>{employees.map((employee)=><EmployeeRow key={employee.id} employee={employee} onToggle={allowAccountManagement&&!managerMode?()=>setActive(employee):undefined} onRename={allowAccountManagement&&!managerMode?()=>setRenaming({id:employee.id,full_name:employee.full_name}):undefined}/>)}</tbody></table></div>:<EmptyState icon={Users} title="لا توجد حسابات موظفين" description={allowAccountManagement?"ادعُ الموظف إلى حسابه لإتاحة تسجيل الأجهزة باسمه.":"ستظهر هنا حسابات الفريق بعد إضافتها بواسطة المالك."} action={allowAccountManagement&&<button className="secondary-button" onClick={()=>setCreating(true)}><Plus size={16}/> إضافة حساب جديد</button>}/>}
    </Surface>
    {creating&&<AccountInviteDialog forcedRole={managerMode?'employee':undefined} onClose={()=>setCreating(false)} onCreated={async()=>{setCreating(false);setNotice('تم إنشاء الحساب.');await load()}}/>}
    {renaming&&<AccountNameDialog account={renaming} onClose={()=>setRenaming(null)} onSubmit={async(name)=>{const {error:saveError}=await client.from('profiles').update({full_name:name}).eq('id',renaming.id);if(saveError){setError(backendMessage(saveError));return false}setNotice('تم تحديث اسم الحساب.');setRenaming(null);await load();return true}}/>}
  </>
}

function EmployeeRow({employee,onToggle,onRename}:{employee:EmployeeAccount;onToggle?:()=>void;onRename?:()=>void}) {
  return <tr><td><div className="person-cell"><span className="person-avatar">{employee.full_name.slice(0,1)}</span><span><b>{employee.full_name}</b><small>{employee.id.slice(0,8)}</small></span></div></td><td><span className={`account-state ${employee.is_active?'is-on':'is-off'}`}><i/>{employee.is_active?'نشط':'معطل'}</span></td>{(onToggle||onRename)&&<td className="account-actions">{onRename&&<button className="row-edit" onClick={onRename}>تعديل الاسم</button>}{onToggle&&<button className="row-edit" onClick={onToggle}>{employee.is_active?'تعطيل الحساب':'تفعيل الحساب'}</button>}</td>}</tr>
}

function AccountNameDialog({account,onClose,onSubmit}:{account:{id:string;full_name:string};onClose:()=>void;onSubmit:(name:string)=>Promise<boolean>}) {
  const [name,setName]=useState(account.full_name);const [busy,setBusy]=useState(false);const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError('');const ok=await onSubmit(name.trim());if(!ok)setError('تعذر تحديث الاسم. تحقق من الصلاحية والاتصال.');setBusy(false)}
  return <Dialog title="تعديل اسم الحساب" subtitle="يُحدّث الاسم الظاهر في سجل المركز." onClose={onClose}><form className="form-stack" onSubmit={submit}><label>الاسم الظاهر<input required minLength={2} maxLength={120} value={name} onChange={(event)=>setName(event.target.value)}/></label><Feedback error={error}/><div className="dialog-actions"><button className="primary-button" disabled={busy} type="submit">{busy?'جارٍ الحفظ…':'حفظ الاسم'}</button><button className="cancel-button" type="button" onClick={onClose}>إلغاء</button></div></form></Dialog>
}

export function AdminsPage() {
  const [admins,setAdmins]=useState<Profile[]>([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [creating,setCreating]=useState(false)
  const [renaming,setRenaming]=useState<Profile|null>(null)
  async function load(){setLoading(true);const {data,error:loadError}=await client.from('profiles').select('id,full_name,role,is_active,can_view_financials,can_manage_payments,can_change_employee_rates').eq('role','admin').order('full_name');if(loadError)setError(backendMessage(loadError));else setAdmins((data??[]) as Profile[]);setLoading(false)}
  useEffect(()=>{void load()},[])
  async function savePermissions(adminId:string,flags:{can_view_financials:boolean;can_manage_payments:boolean;can_change_employee_rates:boolean}){const {error:saveError}=await client.rpc('set_admin_permissions',{p_admin_id:adminId,...flags});if(saveError){setError(backendMessage(saveError));return false}setNotice('تم تحديث صلاحيات المدير.');await load();return true}
  async function toggleActive(admin:Profile){if(!window.confirm(`هل تريد ${admin.is_active?'تعطيل':'تفعيل'} حساب ${admin.full_name}؟`))return;const {error:updateError}=await client.from('profiles').update({is_active:!admin.is_active}).eq('id',admin.id);if(updateError)setError(backendMessage(updateError));else{setNotice('تم تحديث حالة الحساب.');await load()}}
  return <>
    <PageIntro eyebrow="إدارة الصلاحيات" title="المديرون" description="أنشئ حساب المدير وحدد نطاق وصوله المالي." action={<button className="primary-button" onClick={()=>setCreating(true)}><Plus size={17}/> إضافة مدير</button>}/>
    <Feedback error={error} success={notice}/>
    <Surface className="list-surface"><SurfaceHeading eyebrow="حسابات الإدارة" title={`${count(admins.length)} مدير`}/>
      {loading?<LoadingRows/>:admins.length?<div className="admin-list">{admins.map((admin)=><AdminPermissionCard key={admin.id} admin={admin} onSave={savePermissions} onToggle={()=>toggleActive(admin)} onRename={()=>setRenaming(admin)}/>)}</div>:<EmptyState icon={ShieldCheck} title="لا توجد حسابات مديرين" description="ادعُ مديرًا وحدد صلاحيات الحساب قبل بدء استخدامه." action={<button className="secondary-button" onClick={()=>setCreating(true)}><Plus size={16}/> إضافة مدير</button>}/>}
    </Surface>
    {creating&&<AccountInviteDialog forcedRole="admin" onClose={()=>setCreating(false)} onCreated={async()=>{setCreating(false);setNotice('تم إنشاء حساب المدير.');await load()}}/>}
    {renaming&&<AccountNameDialog account={renaming} onClose={()=>setRenaming(null)} onSubmit={async(name)=>{const {error:saveError}=await client.from('profiles').update({full_name:name}).eq('id',renaming.id);if(saveError){setError(backendMessage(saveError));return false}setNotice('تم تحديث اسم الحساب.');setRenaming(null);await load();return true}}/>}
  </>
}

function AdminPermissionCard({admin,onSave,onToggle,onRename}:{admin:Profile;onSave:(id:string,flags:{can_view_financials:boolean;can_manage_payments:boolean;can_change_employee_rates:boolean})=>Promise<boolean>;onToggle:()=>void;onRename:()=>void}) {
  const [flags,setFlags]=useState({can_view_financials:admin.can_view_financials,can_manage_payments:admin.can_manage_payments,can_change_employee_rates:admin.can_change_employee_rates})
  const [busy,setBusy]=useState(false)
  useEffect(()=>setFlags({can_view_financials:admin.can_view_financials,can_manage_payments:admin.can_manage_payments,can_change_employee_rates:admin.can_change_employee_rates}),[admin])
  async function submit(){setBusy(true);await onSave(admin.id,flags);setBusy(false)}
  return <article className="admin-permission-card"><div className="admin-card-head"><div className="person-cell"><span className="person-avatar"><ShieldCheck size={16}/></span><span><b>{admin.full_name}</b><small>{admin.is_active?'حساب نشط':'حساب معطل'}</small></span></div><div className="account-actions"><button className="row-edit" onClick={onRename}>تعديل الاسم</button><button className="row-edit" onClick={onToggle}>{admin.is_active?'تعطيل الحساب':'تفعيل الحساب'}</button></div></div><div className="permission-grid">{[
    ['can_view_financials','عرض الحسابات المالية'],['can_manage_payments','تسجيل دفعات الموظفين'],['can_change_employee_rates','إدارة حسابات الموظفين'],
  ].map(([key,label])=><label className="permission-toggle" key={key}><input type="checkbox" checked={flags[key as keyof typeof flags]} onChange={(event)=>setFlags({...flags,[key]:event.target.checked})}/><span>{label}</span></label>)}</div><button className="secondary-button save-permissions" disabled={busy} onClick={submit}>{busy?'جارٍ الحفظ…':'حفظ الصلاحيات'}</button></article>
}

function AccountInviteDialog({forcedRole,onClose,onCreated}:{forcedRole?:'admin'|'employee';onClose:()=>void;onCreated:()=>Promise<void>}) {
  const [role,setRole]=useState<'admin'|'employee'>(forcedRole??'employee')
  const [name,setName]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [username,setUsername]=useState('')
  const [flags,setFlags]=useState({can_view_financials:false,can_manage_payments:false,can_change_employee_rates:false})
  const [busy,setBusy]=useState(false);const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError('');const {error:invokeError}=await client.functions.invoke('admin-create-user',{body:{email,full_name:name,username,password,role,...flags}});if(invokeError){setError(backendMessage(invokeError));setBusy(false);return}await onCreated();setBusy(false)}
  return <Dialog title={forcedRole==='admin'?'إضافة مدير':'إضافة حساب جديد'} subtitle="أدخل بيانات الحساب الأساسية. يمكن تغيير كلمة المرور لاحقًا عبر البريد." onClose={onClose}><form className="form-stack" onSubmit={submit}>
    {!forcedRole&&<label>نوع الحساب<select value={role} onChange={(event)=>setRole(event.target.value as 'admin'|'employee')}><option value="employee">موظف</option><option value="admin">مدير</option></select></label>}
    <label>اسم الحساب<input required minLength={3} maxLength={32} pattern="[A-Za-z0-9_.-]+" value={username} onChange={(event)=>setUsername(event.target.value.toLowerCase())} /></label><label>الاسم الظاهر<input required minLength={2} maxLength={120} value={name} onChange={(event)=>setName(event.target.value)}/></label>
    <label>البريد الإلكتروني<input required type="email" value={email} onChange={(event)=>setEmail(event.target.value)}/></label><label>كلمة المرور<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(event)=>setPassword(event.target.value)}/></label>
    {role==='employee'?null:<div className="permission-grid invite-permissions">{[['can_view_financials','عرض الحسابات المالية'],['can_manage_payments','تسجيل الدفعات'],['can_change_employee_rates','إدارة حسابات الموظفين']].map(([key,label])=><label className="permission-toggle" key={key}><input type="checkbox" checked={flags[key as keyof typeof flags]} onChange={(event)=>setFlags({...flags,[key]:event.target.checked})}/><span>{label}</span></label>)}</div>}
    <Feedback error={error}/><div className="dialog-actions"><button className="primary-button" disabled={busy} type="submit">{busy?'جارٍ إنشاء الحساب…':'إنشاء الحساب'}</button><button className="cancel-button" type="button" onClick={onClose}>إلغاء</button></div>
  </form></Dialog>
}

export function AccountsPage({profile,employeeSelf=false}:{profile:Profile;employeeSelf?:boolean}) {
  const [searchParams,setSearchParams]=useSearchParams()
  const selectedId=employeeSelf?profile.id:searchParams.get('employee')??''
  const [summaries,setSummaries]=useState<EmployeeSummary[]>([])
  const [devices,setDevices]=useState<DeviceRecord[]>([])
  const [payments,setPayments]=useState<EmployeePayment[]>([])
  const [deleteBusy,setDeleteBusy]=useState(false)
  const [reloadKey,setReloadKey]=useState(0)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    async function load(){setLoading(true);setError('')
      const [{data:summaryData,error:summaryError},{data:deviceData,error:deviceError},{data:paymentData,error:paymentError}]=await Promise.all([
        client.rpc('employee_financial_summary',{p_employee_id:selectedId||null}),
        selectedId?client.rpc('list_devices',{p_employee_id:selectedId,p_device_type:null,p_search:null}):Promise.resolve({data:[],error:null}),
        selectedId?client.from('employee_payments').select('id,employee_profile_id,amount,paid_at,notes,created_by').eq('employee_profile_id',selectedId).order('paid_at',{ascending:false}):Promise.resolve({data:[],error:null}),
      ])
      if(!active)return
      if(summaryError||deviceError||paymentError)setError(backendMessage(summaryError??deviceError??paymentError))
      else{setSummaries((summaryData??[]) as EmployeeSummary[]);setDevices((deviceData??[]) as DeviceRecord[]);setPayments((paymentData??[]) as EmployeePayment[])}
      setLoading(false)
    }
    void load();return()=>{active=false}
  },[selectedId,profile.role,reloadKey])

  const selected=employeeSelf?summaries[0]:summaries.find((summary)=>summary.employee_profile_id===selectedId)
  async function deleteAllEmployeeDevices(){if(!selectedId||!window.confirm('سيتم حذف جميع سجلات الأجهزة لهذا الموظف نهائيًا. لن يتم حذف حساب الموظف أو الدفعات. هل تريد المتابعة؟'))return;setDeleteBusy(true);const {error:deleteError}=await client.rpc('delete_employee_device_records',{p_employee_id:selectedId});if(deleteError)setError(backendMessage(deleteError));else{setReloadKey(value=>value+1);setError('');}setDeleteBusy(false)}
  const title=employeeSelf?'حسابي':'حسابات الموظفين'
  return <>
    <PageIntro eyebrow={employeeSelf?'الحساب الشخصي':'المستحقات'} title={employeeSelf?'حسابي':selected?.full_name??title} description={employeeSelf?'راجع الأجهزة والمبالغ التي اعتمدها المدير أو المالك والدفعات المسجلة.':'راجع مستحقات كل موظف التي يحددها المدير أو المالك يدويًا والدفعات المصروفة.'}/>
    <Feedback error={error}/>
    {!employeeSelf&&!selectedId&&<Surface className="list-surface"><SurfaceHeading eyebrow="ملخص الفريق" title={`${count(summaries.length)} موظف`}/>{loading?<LoadingRows/>:summaries.length?<div className="table-scroll"><table className="orders-table account-table"><thead><tr><th>الموظف</th><th>الأجهزة</th><th>الشاشات</th><th>الريسيفرات</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead><tbody>{summaries.map((row)=><tr key={row.employee_profile_id}><td><b className="customer-name">{row.full_name}</b></td><td>{count(row.device_count)}</td><td>{count(row.screen_count)}</td><td>{count(row.receiver_count)}</td><td>{money(row.employee_entitlement)}</td><td>{money(row.paid)}</td><td>{money(row.outstanding)}</td><td><button className="row-edit" onClick={()=>setSearchParams({employee:row.employee_profile_id})}>تفاصيل الحساب</button></td></tr>)}</tbody></table></div>:<EmptyState icon={Coins} title="لا توجد حسابات موظفين" description="سيظهر ملخص الحساب بعد تسجيل الموظفين والأجهزة."/>}</Surface>}
    {(employeeSelf||selectedId)&&<>
      {!employeeSelf&&<button className="quiet-link back-link" onClick={()=>setSearchParams({})}><ArrowDownLeft size={15}/> العودة إلى كل الحسابات</button>}
      {loading?<LoadingRows/>:selected?<>
        <MetricGrid items={[
          {label:'الأجهزة المسجلة',value:selected.device_count,icon:ClipboardList,tone:'indigo'},
          {label:'الشاشات',value:selected.screen_count,icon:Laptop,tone:'sand'},
          {label:'الريسيفرات',value:selected.receiver_count,icon:Wrench,tone:'sage'},
          {label:'إجمالي المستحق',value:money(selected.employee_entitlement),icon:Coins,tone:'sage'},
          {label:'المدفوع / المتبقي',value:`${money(selected.paid)} / ${money(selected.outstanding)}`,icon:Check,tone:'plum'},
        ]}/>
        <section className="account-detail-grid"><Surface className="list-surface"><SurfaceHeading eyebrow="الأجهزة" title={`${count(devices.length)} جهاز`} action={<div className="account-actions">{!employeeSelf&&<button className="danger-button" disabled={deleteBusy||!devices.length} onClick={()=>void deleteAllEmployeeDevices()}>{deleteBusy?'جارٍ الحذف…':'حذف جميع سجلات الموظف'}</button>}<Link className="quiet-link" to={employeeSelf?'/devices':`/devices?employee=${selectedId}`}>فتح السجل <ArrowDownLeft size={15}/></Link></div>}/>{devices.length?<DeviceTable devices={devices} profile={profile}/>:<EmptyState title="لا توجد أجهزة مرتبطة بالحساب" description="لا توجد عمليات مسجلة لهذا الموظف."/>}</Surface>
          <Surface className="list-surface"><SurfaceHeading eyebrow="الدفعات" title={`${count(payments.length)} دفعة`}/>{payments.length?<PaymentsTable payments={payments} names={new Map([[selected.employee_profile_id,selected.full_name]])}/>:<EmptyState icon={Coins} title="لا توجد دفعات مسجلة" description="ستظهر الدفعات التي يسجلها المالك أو المدير المصرح له."/>}</Surface></section>
      </>:<EmptyState title="لا يوجد حساب بهذا الاختيار" description="اختر موظفًا من القائمة أو راجع صلاحية الحساب."/>}
    </>}
  </>
}

export function PaymentsPage() {
  const [employees,setEmployees]=useState<Array<{id:string;name:string}>>([])
  const [payments,setPayments]=useState<EmployeePayment[]>([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [dialog,setDialog]=useState(false)
  async function load(){setLoading(true);setError('');const [{data:people,error:peopleError},{data:rows,error:rowsError}]=await Promise.all([
    client.from('profiles').select('id,full_name').eq('role','employee').order('full_name'),
    client.from('employee_payments').select('id,employee_profile_id,amount,paid_at,notes,created_by').order('paid_at',{ascending:false}),
  ]);if(peopleError||rowsError)setError(backendMessage(peopleError??rowsError));else{setEmployees((people??[]).map((person)=>({id:person.id,name:person.full_name})));setPayments((rows??[]) as EmployeePayment[])}setLoading(false)}
  useEffect(()=>{void load()},[])
  const names=useMemo(()=>new Map(employees.map((employee)=>[employee.id,employee.name])),[employees])
  async function createPayment(employeeId:string,amount:number,notes:string){const {error:paymentError}=await client.rpc('record_employee_payment',{p_employee_id:employeeId,p_amount:amount,p_notes:notes});if(paymentError){setError(backendMessage(paymentError));return false}setNotice('تم تسجيل الدفعة.');setDialog(false);await load();return true}
  return <>
    <PageIntro eyebrow="حركة الحسابات" title="الدفعات" description="سجل المبالغ المصروفة للموظفين مع تاريخها وملاحظاتها." action={<button className="primary-button" onClick={()=>setDialog(true)}><Plus size={17}/> تسجيل دفعة</button>}/>
    <Feedback error={error} success={notice}/>
    <Surface className="list-surface"><SurfaceHeading eyebrow="سجل الصرف" title={`${count(payments.length)} دفعة`}/>{loading?<LoadingRows/>:payments.length?<PaymentsTable payments={payments} names={names}/>:<EmptyState icon={Coins} title="لا توجد دفعات مسجلة" description="بعد تسجيل دفعة للموظف ستظهر هنا." action={<button className="secondary-button" onClick={()=>setDialog(true)}><Plus size={16}/> تسجيل أول دفعة</button>}/>}</Surface>
    {dialog&&<PaymentDialog employees={employees} onClose={()=>setDialog(false)} onSubmit={createPayment}/>}
  </>
}

function PaymentsTable({payments,names}:{payments:EmployeePayment[];names:Map<string,string>}) {
  return <div className="table-scroll"><table className="orders-table"><thead><tr><th>الموظف</th><th>قيمة الدفعة</th><th>التاريخ</th><th>ملاحظات</th></tr></thead><tbody>{payments.map((payment)=><tr key={payment.id}><td className="customer-name">{names.get(payment.employee_profile_id)??'موظف'}</td><td><b className="payment-amount">{money(payment.amount)}</b></td><td className="secondary-text">{dateTime(payment.paid_at)}</td><td>{payment.notes||'—'}</td></tr>)}</tbody></table></div>
}

function PaymentDialog({employees,onClose,onSubmit}:{employees:Array<{id:string;name:string}>;onClose:()=>void;onSubmit:(employeeId:string,amount:number,notes:string)=>Promise<boolean>}) {
  const [employeeId,setEmployeeId]=useState(employees[0]?.id??'');const [amount,setAmount]=useState('');const [notes,setNotes]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError('');const ok=await onSubmit(employeeId,Number(amount),notes);if(!ok)setError('تعذر تسجيل الدفعة. تحقق من المبلغ والصلاحية.');setBusy(false)}
  return <Dialog title="تسجيل دفعة" subtitle="تُضاف الدفعة إلى سجل الموظف ولا تغيّر تكاليف الأجهزة." onClose={onClose}><form className="form-stack" onSubmit={submit}>
    <label>الموظف<select required value={employeeId} onChange={(event)=>setEmployeeId(event.target.value)}><option value="">اختر الموظف</option>{employees.map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
    <label>قيمة الدفعة<input required type="number" min="0.01" step="0.01" value={amount} onChange={(event)=>setAmount(event.target.value)}/></label>
    <label>ملاحظات<textarea maxLength={1000} rows={3} value={notes} onChange={(event)=>setNotes(event.target.value)}/></label>
    <Feedback error={error}/><div className="dialog-actions"><button className="primary-button" type="submit" disabled={busy||!employeeId}>{busy?'جارٍ التسجيل…':'حفظ الدفعة'}</button><button className="cancel-button" type="button" onClick={onClose}>إلغاء</button></div>
  </form></Dialog>
}

export function ActivityPage() {
  const [entries,setEntries]=useState<ActivityEntry[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState('')
  useEffect(()=>{client.rpc('owner_activity_log',{p_limit:200}).then(({data,error:loadError})=>{if(loadError)setError(backendMessage(loadError));else setEntries((data??[]) as ActivityEntry[]);setLoading(false)})},[])
  const labels:Record<string,string>={device_registered:'تسجيل جهاز',device_updated:'تعديل بيانات جهاز',cost_set:'تحديد سعر',cost_updated:'تعديل سعر',device_written_off:'شطب جهاز',device_write_off_cancelled:'إلغاء شطب',employee_rate_changed:'تحديث بيانات حساب',employee_payment_recorded:'تسجيل دفعة',account_updated:'تعديل حساب أو صلاحية',account_invited:'دعوة حساب',system_settings_updated:'تعديل إعدادات النظام'}
  return <>
    <PageIntro eyebrow="الرقابة والمراجعة" title="سجل النشاط" description="تتبّع التغييرات التي سُجلت في قاعدة البيانات ومن نفذها."/>
    <Feedback error={error}/><Surface className="list-surface"><SurfaceHeading eyebrow="سجل محمي" title={`${count(entries.length)} عملية`}/>{loading?<LoadingRows/>:entries.length?<div className="activity-feed">{entries.map((entry)=><article className="audit-row" key={entry.id}><span className="audit-mark"><Activity size={16}/></span><div className="audit-copy"><b>{labels[entry.action]??entry.action}</b><span>{entry.actor_name} · {entry.entity_type==='device'?'جهاز':entry.entity_type==='payment'?'دفعة':entry.entity_type==='employee'?'موظف':'حساب'}</span>{typeof entry.details.operation_number==='string'&&<small>{entry.details.operation_number}</small>}</div><time>{dateTime(entry.occurred_at)}</time></article>)}</div>:<EmptyState icon={Activity} title="لا توجد عمليات مسجلة" description="ستظهر هنا التغييرات التي ينفذها المستخدمون."/>}</Surface>
  </>
}

export function SettingsPage() {
  const [businessName,setBusinessName]=useState('');const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('')
  useEffect(()=>{client.from('system_settings').select('business_name').eq('singleton',true).single().then(({data,error:loadError})=>{if(loadError)setError(backendMessage(loadError));else setBusinessName(data.business_name);setLoading(false)})},[])
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError('');setNotice('');const {error:saveError}=await client.rpc('update_system_settings',{p_business_name:businessName,p_currency_code:'EGP'});if(saveError)setError(backendMessage(saveError));else setNotice('تم حفظ إعدادات المركز.');setBusy(false)}
  return <>
    <PageIntro eyebrow="تهيئة المركز" title="الإعدادات" description="أدر بيانات المركز الأساسية التي تظهر في مساحة العمل."/>
    <Feedback error={error} success={notice}/><Surface className="settings-surface"><SurfaceHeading eyebrow="بيانات المركز" title="إعدادات النظام"/>{loading?<LoadingRows/>:<form className="settings-form" onSubmit={submit}><label>اسم المركز<input maxLength={160} value={businessName} onChange={(event)=>setBusinessName(event.target.value)}/></label><div className="setting-readonly"><span>العملة</span><b>الجنيه المصري · ج.م</b></div><div className="dialog-actions"><button className="primary-button" disabled={busy} type="submit">{busy?'جارٍ الحفظ…':'حفظ الإعدادات'}</button></div></form>}</Surface>
  </>
}


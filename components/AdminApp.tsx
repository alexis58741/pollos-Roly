'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, Bell, CalendarDays, Check, ChefHat, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign, Clock3, CreditCard, LayoutDashboard, Menu, Moon, MoreHorizontal, Package, Pencil, Plus, Power, Search, Settings, ShoppingBag, ShoppingBasket, Store, Sun, Trash2, Users, UtensilsCrossed, X } from 'lucide-react';
import { Branch, Category, Data, Employee, localDate, Product, Stock } from '../lib/data';
import MenuCategories from './MenuCategories';
import ProductEditor from './ProductEditor';
import { effectivePrice, productPhotoUrl } from '../lib/products';
import { navigation, navigationGroups, advancedSections } from '../lib/navigation';
import AdminModules from './AdminModules';
import AdminShiftPassword from './AdminShiftPassword';
import { csvDownload, paymentTotal } from '../lib/business';
import { createSystemUser, deleteBranchRecord, deleteCatalogRecord, deleteStockRecord, deleteSystemUser, loadAdminData, loadAttendanceDiscountPreview, saveAdminMutation, saveEmployeeFaceTemplate } from '../app/admin/actions';
import { planMutation, type Mutation } from '../lib/supabase/operations';
import ConfirmSignOutForm from './ConfirmSignOutForm';
import { inventoryAlerts, matchingBranches } from '../lib/admin-selectors';
import AdminAttendance from './AdminAttendance';
import AdminAttendanceTime from './AdminAttendanceTime';
import BranchControl from './BranchControl';
import BeverageAlerts from './BeverageAlerts';
import InstallAppButton from './InstallAppButton';

const money = (n: number) => `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type Entity = 'products' | 'stock' | 'employees' | 'branches' | 'categoryRecords';
type Modal = { entity: Entity; item?: Product | Stock | Employee | Branch | Category } | null;

export default function AdminApp({ section }: { section: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [branch, setBranch] = useState('all');
  const [period, setPeriod] = useState('today');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Todos');
  const [menuView, setMenuView] = useState<'products' | 'categories'>('products');
  const [status, setStatus] = useState('Todos');
  const [mobile, setMobile] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({ principal: true, catalogo: true, inventario: true, analisis: true, personal: true, negocio: true, sistema: true });
  const [notice, setNotice] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [alerts, setAlerts] = useState(false);
  const [accountMenu, setAccountMenu] = useState(false);
  const [lightMode, setLightMode] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [stockToDelete, setStockToDelete] = useState<Stock | null>(null);
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null);
  const [catalogToDelete, setCatalogToDelete] = useState<{ kind: 'product' | 'category'; id: string; name: string } | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    try { setLightMode(window.localStorage.getItem('pollos-roly-admin-theme') === 'light'); } catch { /* El tema permanece oscuro si el almacenamiento local está bloqueado. */ }
  }, []);
  function toggleTheme() {
    setLightMode(current => {
      const next = !current;
      try { window.localStorage.setItem('pollos-roly-admin-theme', next ? 'light' : 'dark'); } catch { /* El cambio sigue activo hasta salir de esta página. */ }
      return next;
    });
  }
  useEffect(() => {
    let active = true;
    loadAdminData().then(result => { if (!active) return; if (result.data) setData(result.data); else setLoadError(result.error || 'No se pudieron cargar los datos.'); }).catch(() => { if (active) setLoadError('No se pudo conectar con el servidor.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const activeGroup = navigation.find(item => item.id === section)?.group;
    if (activeGroup) setOpenNavGroups(current => ({ ...current, [activeGroup]: true }));
  }, [section]);
  useEffect(() => {
    if (modal || selectedOrder) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [modal, selectedOrder]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 4500); return () => clearTimeout(timer); }, [notice]);
  async function refresh() {
    if (savingRef.current) return;
    savingRef.current = true; setSaving(true);
    try { const result = await loadAdminData(); if (result.data) { setData(result.data); setLoadError(''); setMutationError(''); setNeedsRefresh(false); setRefreshCount(v => v + 1); setModal(null); setNotice('Datos actualizados desde Supabase'); } else setLoadError(result.error || 'No se pudo actualizar.'); }
    catch { setLoadError('No se pudo conectar con el servidor.'); }
    finally { savingRef.current = false; setSaving(false); }
  }
  async function update(next: Data, message: string, attachment?: { product: Product; photo: FormData } | { operation: Mutation }) {
    if (!data || savingRef.current) return false;
    if (needsRefresh) { setNotice('Actualiza los datos antes de guardar otro cambio.'); return false; }
    setMutationError('');
    let operation;
    try { operation = attachment && 'operation' in attachment ? attachment.operation : attachment ? { collection: 'products', create: !data.products.some(p => p.id === attachment.product.id), record: { ...attachment.product } } : planMutation(data, next); }
    catch (error) {
      const detail = error instanceof Error ? error.message : 'Revisa los cambios.';
      setNotice(detail);
      if (detail === 'No hay cambios para guardar.') return true;
      setMutationError(detail); return false;
    }
    savingRef.current = true; setSaving(true);
    try {
      const result = await saveAdminMutation(operation, attachment && 'photo' in attachment ? attachment.photo : undefined);
      if (!result.ok) { setMutationError(result.error || 'No se pudo guardar.'); setNotice(result.error || 'No se pudo guardar.'); return false; }
      if (result.settings) {
        setData({ ...data, settings: result.settings });
        setLoadError('');
        setRefreshCount(v => v + 1);
      } else if (result.data) setData(result.data);
      else setNeedsRefresh(true);
      setNotice(result.warning || message); return true;
    } catch {
      const settingsOnly = operation.collection === 'settings';
      const detail = settingsOnly
        ? 'No se pudo confirmar el guardado. Revisá tu conexión y volvé a pulsar Guardar cambios.'
        : 'No se pudo confirmar el resultado. Actualiza los datos antes de reintentar para evitar duplicados.';
      if (!settingsOnly) setNeedsRefresh(true);
      setMutationError(detail); setNotice(detail); return false;
    }
    finally { savingRef.current = false; setSaving(false); }
  }
  async function removeStock() {
    if (!stockToDelete || savingRef.current) return;
    if (needsRefresh) { setNotice('Actualiza los datos antes de eliminar un insumo.'); return; }
    savingRef.current = true; setSaving(true); setMutationError('');
    try {
      const result = await deleteStockRecord(stockToDelete.id);
      if (!result.ok) { setMutationError(result.error || 'No se pudo eliminar el insumo.'); return; }
      if (result.data) setData(result.data); else setNeedsRefresh(true);
      setNotice(result.error || `Insumo “${stockToDelete.name}” eliminado.`);
      setStockToDelete(null);
    } catch {
      setMutationError('No se pudo confirmar la eliminación. Actualiza los datos antes de volver a intentarlo.');
      setNeedsRefresh(true);
    } finally { savingRef.current = false; setSaving(false); }
  }
  async function removeBranch() {
    if (!branchToDelete || savingRef.current) return;
    if (needsRefresh) { setNotice('Actualiza los datos antes de eliminar una sucursal.'); return; }
    savingRef.current = true; setSaving(true); setMutationError('');
    try {
      const result = await deleteBranchRecord(branchToDelete.id);
      if (!result.ok) { setMutationError(result.error || 'No se pudo eliminar la sucursal.'); return; }
      if (result.data) setData(result.data); else setNeedsRefresh(true);
      if (branch === branchToDelete.id) setBranch('all');
      setNotice(result.error || `Sucursal “${branchToDelete.name}” eliminada.`);
      setBranchToDelete(null);
    } catch {
      setMutationError('No se pudo confirmar la eliminación. Actualiza los datos antes de volver a intentarlo.');
      setNeedsRefresh(true);
    } finally { savingRef.current = false; setSaving(false); }
  }
  async function toggleBranchActive(item: Branch) {
    if (!data) return;
    if (item.active && data.branches.filter(b => b.active).length <= 1) {
      setNotice('Debe quedar al menos una sucursal activa.');
      return;
    }
    const next = { ...data, branches: data.branches.map(b => b.id === item.id ? { ...b, active: !b.active } : b) };
    await update(next, `Sucursal “${item.name}” ${item.active ? 'desactivada' : 'activada'}.`);
  }
  async function removeCatalogItem() {
    if (!catalogToDelete || savingRef.current) return;
    if (needsRefresh) { setNotice('Actualiza los datos antes de eliminar un registro.'); return; }
    savingRef.current = true; setSaving(true); setMutationError('');
    try {
      const result = await deleteCatalogRecord(catalogToDelete.kind, catalogToDelete.id);
      if (!result.ok) { setMutationError(result.error || 'No se pudo eliminar el registro.'); return; }
      if (result.data) setData(result.data); else setNeedsRefresh(true);
      setNotice(result.error || `${catalogToDelete.kind === 'product' ? 'Producto' : 'Categoría'} “${catalogToDelete.name}” eliminado.`);
      setCatalogToDelete(null);
    } catch {
      setMutationError('No se pudo confirmar la eliminación. Actualiza los datos antes de volver a intentarlo.');
      setNeedsRefresh(true);
    } finally { savingRef.current = false; setSaving(false); }
  }
  if (!data) return <div className="loading"><ChefHat size={42} /><p>{loadError || 'Cargando…'}</p>{loadError && <><button className="button" onClick={refresh}>Reintentar</button><ConfirmSignOutForm><button className="button">Volver a iniciar sesión</button></ConfirmSignOutForm></>}</div>;
  const current = navigation.find(n => n.id === section)!;
  const branchName = (id: string) => data.branches.find(b => b.id === id)?.name || 'Sin sucursal';
  const inBranch = (item: { branch: string }) => branch === 'all' || item.branch === branch;
  const today = localDate();
  const start = new Date(`${today}T00:00:00-04:00`);
  start.setDate(start.getDate() - (period === 'week' ? 6 : period === 'month' ? 29 : 0));
  const orders = data.orders.filter(o => inBranch(o) && new Date(o.date) >= start && localDate(new Date(o.date)) <= today);
  const completed = orders.filter(o => o.status !== 'Cancelado' && o.payment !== 'Consumo interno');
  const revenue = completed.reduce((s, o) => s + o.total, 0);
  const periodDays = period === 'week' ? 7 : period === 'month' ? 30 : 1;
  const previousStart = new Date(start);
  previousStart.setDate(previousStart.getDate() - periodDays);
  const previousOrders = data.orders.filter(o => inBranch(o) && new Date(o.date) >= previousStart && new Date(o.date) < start && o.status !== 'Cancelado' && o.payment !== 'Consumo interno');
  const previousRevenue = previousOrders.reduce((s, o) => s + o.total, 0);
  const changePercent = (current: number, previous: number) => previous ? Math.round(((current - previous) / previous) * 100) : current ? 100 : 0;
  const lowStock = inventoryAlerts(data, branch);
  const filteredOrders = orders.filter(o => `${o.ticket || o.id} ${o.customer}`.toLowerCase().includes(query.toLowerCase()) && (status === 'Todos' || o.status === status));
  const categories = [...new Set([...(data.categories || []), ...data.products.map(p => p.category)])];
  const products = data.products.filter(p => p.name.toLowerCase().includes(query.toLowerCase()) && (category === 'Todos' || p.category === category));
  const records = section === 'inventario' ? data.stock.filter(inBranch).filter(i => i.name.toLowerCase().includes(query.toLowerCase())) : matchingBranches(data, branch, query);
  const openEntity = section === 'menu' ? 'products' : section === 'inventario' ? 'stock' : 'branches';
  const entityNames: Record<Entity, string> = { products: 'producto', stock: 'insumo', employees: 'integrante', branches: 'sucursal', categoryRecords: 'categoría' };
  function exportOrders() {
    csvDownload(`pollos-roly-ventas-${today}`, ['Pedido', 'Fecha', 'Cliente', 'Sucursal', 'Pago', 'Estado', 'Total Bs'], filteredOrders.map(o => [o.ticket || o.id, o.date, o.customer, branchName(o.branch), o.payment, o.status, o.total]));
    setNotice('Reporte de ventas exportado');
  }
  async function saveEntity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!modal || !data) return;
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(form.entries());
    const base = { id: modal.item?.id || crypto.randomUUID(), name: String(values.name).trim() };
    if (!base.name) { setMutationError('El nombre no puede estar vacío ni contener solo espacios.'); return; }
    let item;
    if (modal.entity === 'categoryRecords') item = { ...base, active: values.active === 'on' };
    else if (modal.entity === 'stock') item = { ...base, branch: String(values.branch), quantity: Number(values.quantity), minimum: Number(values.minimum), unit: String(values.unit).trim() };
    else if (modal.entity === 'employees') item = { ...base, role: String(values.role), branch: String(values.branch), phone: String(values.phone).trim(), active: values.active === 'on' };
    else item = { ...base, address: String(values.address).trim(), phone: String(values.phone).trim(), active: values.active === 'on' };
    const list = data[modal.entity] || [];
    const next = { ...data, [modal.entity]: modal.item ? list.map(i => i.id === item.id ? item : i) : [...list, item] };
    if (await update(next, `${entityNames[modal.entity][0].toUpperCase()}${entityNames[modal.entity].slice(1)} guardado correctamente`)) setModal(null);
  }
  const order = data.orders.find(o => o.id === selectedOrder);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const amounts = hours.map(h => completed.filter(o => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/La_Paz', hour: '2-digit', hour12: false }).format(new Date(o.date))) === h).reduce((s, o) => s + o.total, 0));
  const maxAmount = Math.max(...amounts, 100);
  const chartPoints = amounts.map((value, index) => ({ x: index * 900 / (amounts.length - 1), y: 175 - value / maxAmount * 160 }));
  const chartLinePath = chartPoints.reduce((path, point, index, points) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const before = points[index - 2] || previous;
    const after = points[index + 1] || point;
    const c1x = previous.x + (point.x - before.x) / 6;
    const c1y = previous.y + (point.y - before.y) / 6;
    const c2x = point.x - (after.x - previous.x) / 6;
    const c2y = point.y - (after.y - previous.y) / 6;
    return `${path} C ${c1x} ${c1y} ${c2x} ${c2y} ${point.x} ${point.y}`;
  }, '');
  const chartAreaPath = `${chartLinePath} L 900 180 L 0 180 Z`;
  const peakAmount = Math.max(...amounts);
  const peakPoint = chartPoints[amounts.indexOf(peakAmount)];
  const bestSellerMap = new Map<string, { name: string; quantity: number; revenue: number; product?: Product }>();
  completed.forEach(o => o.items.split('·').forEach(entry => {
    const match = entry.trim().match(/^(\d+(?:[.,]\d+)?)\s*[×x]\s*(.+)$/i);
    const quantity = match ? Number(match[1].replace(',', '.')) : 1;
    const name = (match?.[2] || entry).trim();
    if (!name) return;
    const product = data.products.find(p => p.name.toLowerCase() === name.toLowerCase());
    const existing = bestSellerMap.get(name) || { name, quantity: 0, revenue: 0, product };
    existing.quantity += quantity;
    existing.revenue += quantity * (product ? effectivePrice(product) : 0);
    bestSellerMap.set(name, existing);
  }));
  const bestSellers = [...bestSellerMap.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 4);
  const paymentColors = ['#ed1c2e', '#ffb43b', '#f3e7d4'];
  const paymentBreakdown = ['Efectivo', 'QR', 'Tarjeta'].map((name, i) => {
    const total = paymentTotal(completed, name);
    return { name, total, percent: revenue ? Math.round(total / revenue * 100) : 0, color: paymentColors[i] };
  });
  let paymentOffset = 0;
  const paymentGradient = paymentBreakdown.map(p => {
    const start = paymentOffset;
    paymentOffset += p.percent;
    return `${p.color} ${start}% ${paymentOffset}%`;
  }).join(', ');
  return <div className={`app-shell ${sidebarHidden ? 'sidebar-hidden' : ''} ${lightMode ? 'light-mode' : ''}`} aria-busy={saving} onKeyDownCapture={event => { if (saving) event.preventDefault(); }}>
    {saving && <div className="saving-mask" role="status">Guardando o actualizando en Supabase…</div>}
    {mobile && <button className="sidebar-shade" aria-label="Cerrar menú" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? 'open' : ''}`}>
      <div className="sidebar-brand-row"><Link href="/admin/dashboard" className="brand"><Image className="brand-logo" src="/images/logo-pollos-roly.png" alt="Logo Pollos Roly" width={54} height={54} priority /><span>pollos <b>roly</b><small>ADMINISTRACIÓN</small></span></Link><button type="button" className="sidebar-hide-button" aria-label="Ocultar barra lateral" title="Ocultar barra lateral" onClick={() => { if (window.matchMedia('(max-width: 760px)').matches) setMobile(false); else setSidebarHidden(true); }}><Menu size={19} /></button></div>
      <div className="workspace"><span className="workspace-icon"><Store size={19} /></span><div>Mi negocio<small>Panel de administrador</small></div><span className="green-dot" /></div>
      <nav className="admin-navigation" aria-label="Administración">{navigationGroups.map(group => <section className="nav-section" key={group.id}><button type="button" className="nav-section-toggle" aria-expanded={openNavGroups[group.id]} onClick={() => setOpenNavGroups(current => ({ ...current, [group.id]: !current[group.id] }))}><span>{group.label}</span><ChevronDown size={14} /></button><div className={`nav-section-links ${openNavGroups[group.id] ? 'is-open' : ''}`} aria-hidden={!openNavGroups[group.id]} inert={!openNavGroups[group.id]}>{group.items.map(n => <Link key={n.id} className={`nav-link ${section === n.id ? 'active' : ''}`} href={n.href} onClick={() => setMobile(false)} title={n.label}><n.icon size={17} /><span>{n.label}</span>{section === n.id && <span className="active-dot" />}</Link>)}</div></section>)}</nav>
      <div className="sidebar-bottom"><InstallAppButton /><div className="sidebar-promo"><Image src="/images/chicken-sidebar.png" alt="El buen sabor siempre suma. Pollos Roly." fill sizes="250px" /></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar">{section === 'dashboard' && <div className="dashboard-garnish" aria-hidden="true"><Image src="/images/chicken-header.png" alt="" fill sizes="(max-width: 760px) 0px, 560px" priority /></div>}<div className="breadcrumb">{!mobile && <button className="icon-button sidebar-toggle" aria-label={sidebarHidden ? 'Mostrar barra lateral' : 'Ocultar barra lateral'} title={sidebarHidden ? 'Mostrar barra lateral' : 'Ocultar barra lateral'} onClick={() => { if (window.matchMedia('(max-width: 760px)').matches) setMobile(true); else setSidebarHidden(value => !value); }}><Menu size={21} /></button>}</div><div className="topbar-actions"><button type="button" className="icon-button theme-toggle" aria-label={lightMode ? 'Activar modo oscuro' : 'Activar modo claro'} title={lightMode ? 'Activar modo oscuro' : 'Activar modo claro'} onClick={toggleTheme}>{lightMode ? <Moon size={19} /> : <Sun size={19} />}</button><div className="alerts-wrap"><button className="icon-button notification" aria-label="Ver alertas de inventario" aria-expanded={alerts} onClick={() => setAlerts(!alerts)}><Bell size={19} />{lowStock.length > 0 && <i />}</button>{alerts && <div className="alerts-panel"><strong>Alertas de inventario</strong>{lowStock.length ? lowStock.map(i => <p key={i.id}>{i.name}<small>{i.quantity} {i.unit} · {branchName(i.branch)}</small></p>) : <p>Todo el inventario está por encima del mínimo.</p>}<Link href="/admin/inventario">Revisar inventario <ArrowRight size={14} /></Link></div>}</div><div className="top-divider" /><div className="account-menu-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAccountMenu(false); }} onKeyDown={event => { if (event.key === 'Escape') setAccountMenu(false); }}><button type="button" className="top-user" aria-haspopup="menu" aria-expanded={accountMenu} aria-controls="account-menu" onClick={() => setAccountMenu(value => !value)}><Image className="avatar small top-brand-logo" src="/images/logo-pollos-roly.png" alt="Logo Pollos Roly" width={40} height={40} /><span>{data.profile.name}<small>{data.settings.name || 'Mi negocio'}</small></span><ChevronDown size={14} /></button>{accountMenu && <div id="account-menu" className="account-menu" role="menu"><ConfirmSignOutForm><button type="submit" role="menuitem"><X size={16} />Cerrar sesión</button></ConfirmSignOutForm></div>}</div></div></header>
      <main>
        {section !== 'dashboard' && <div className="connected-banner"><span><span className="green-dot" /> Datos reales · {data.settings.name}</span><button className="button" onClick={refresh} disabled={saving}>Actualizar datos</button></div>}
        {(loadError || needsRefresh) && <div className="error-banner" role="alert">{loadError || "El cambio se envió a Supabase. Actualiza los datos antes de continuar."}</div>}{!data.branches.some(b => b.active) && <div className="info-note">Empieza creando o activando tu primera <Link href="/admin/sucursales">sucursal</Link>. Después podrás registrar productos, insumos y personal.</div>}
        <BeverageAlerts products={data.products} branches={data.branches} onTransferred={() => { void refresh(); }} />
        <div className={`page-heading ${section === 'dashboard' ? 'dashboard-heading' : ''}`}><div><p className="eyebrow">{section === 'dashboard' ? 'TU NEGOCIO HOY' : 'PANEL DE ADMINISTRADOR'}</p><h1>{section === 'dashboard' ? <>¡Hola, {data.profile.name || 'Administrador'}! <span aria-hidden="true">👋</span></> : current.label}</h1><p className="subtitle">{section === 'dashboard' ? 'Aquí tienes un resumen de tu negocio hoy.' : ({ menu: 'Tu sabor empieza aquí. Organiza lo que ofreces a tus clientes.', ventas: 'Consulta tus pedidos y lleva el control de cada venta.', inventario: 'Controla las existencias por sucursal.', asistencia: 'Consulta quién registró su entrada y a qué hora.', 'tiempo-asistencia': 'Define una hora de entrada y tolerancia general para todos los empleados.', sucursales: 'Gestiona los lugares donde se comparte tu sabor.', 'control-sucursales': 'Supervisa caja, ventas, asistencia e inventario de cada sucursal desde aquí.', configuracion: 'Dale a tu negocio sus propios detalles.' } as Record<string, string>)[section]}</p></div>{section === 'menu' ? <div className="heading-actions"><button className="button" onClick={() => { setMutationError(''); setMenuView('categories'); setModal({ entity: 'categoryRecords' }); }}><Plus size={17} />Agregar categoría</button><button className="button primary" onClick={() => { setMutationError(''); setMenuView('products'); setModal({ entity: 'products' }); }}><Plus size={17} />Agregar producto</button></div> : ['inventario', 'sucursales'].includes(section) ? <button className="button primary" onClick={() => { setMutationError(''); setModal({ entity: openEntity }); }}><Plus size={17} />Agregar {entityNames[openEntity]}</button> : section === 'ventas' ? <button className="button" onClick={exportOrders}><ArrowDownToLine size={16} />Exportar reporte</button> : section === 'dashboard' && <div className="dashboard-heading-actions">{data.branches.filter(b => b.active).length > 1 && <label className="dashboard-select"><Store size={15} /><select aria-label="Filtrar por sucursal" value={branch} onChange={e => { setBranch(e.target.value); setPage(1); }}><option value="all">Todas las sucursales</option>{data.branches.filter(b => b.active).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select><ChevronDown size={14} /></label>}<label className="dashboard-select"><CalendarDays size={15} /><select aria-label="Período de ventas" value={period} onChange={e => { setPeriod(e.target.value); setPage(1); }}><option value="today">Hoy</option><option value="week">Últimos 7 días</option><option value="month">Últimos 30 días</option></select><ChevronDown size={14} /></label></div>}</div>
        {!advancedSections.includes(section) && section !== 'configuracion' && section !== 'dashboard' && <div className="filter-row"><div className="section-context"><span className="green-dot" />{`${section === 'menu' ? (menuView === 'categories' ? (data.categoryRecords || []).filter(c => c.active).length : products.length) : section === 'ventas' ? filteredOrders.length : records.length} registros`}</div><div className="filters">{!(section === 'menu' && menuView === 'categories') && <label className="select-wrap"><Store size={15} /><select aria-label="Filtrar por sucursal" value={branch} onChange={e => { setBranch(e.target.value); setPage(1); }}><option value="all">Todas las sucursales</option>{data.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select><ChevronDown size={13} /></label>}{section === 'ventas' && <label className="select-wrap"><Clock3 size={15} /><select aria-label="Período de ventas" value={period} onChange={e => { setPeriod(e.target.value); setPage(1); }}><option value="today">Hoy</option><option value="week">Últimos 7 días</option><option value="month">Últimos 30 días</option></select><ChevronDown size={13} /></label>}</div></div>}
        {section === 'asistencia' && <AdminAttendance branches={data.branches} />}
        {section === 'tiempo-asistencia' && <AdminAttendanceTime users={data.users} />}
        {section === 'control-sucursales' && <BranchControl data={data} saving={saving} mutate={(operation, message) => update(data, message, { operation })} />}
        {advancedSections.includes(section) && section !== 'asistencia' && section !== 'tiempo-asistencia' && section !== 'control-sucursales' && <AdminModules key={refreshCount} section={section} data={data} saving={saving} update={update} mutate={(operation, message) => update(data, message, { operation })} notify={setNotice} refresh={refresh} mutationError={mutationError} clearMutationError={() => setMutationError('')} createUser={createSystemUser} deleteUser={deleteSystemUser} saveEmployeeFace={saveEmployeeFaceTemplate} loadAttendanceDiscount={loadAttendanceDiscountPreview} />}
        {section === 'dashboard' && <>
          <div className="stats-grid">{[
            { title: 'Ventas totales', value: money(revenue), icon: CircleDollarSign, color: 'orange', detail: `${period === 'today' ? 'Ayer' : 'Período anterior'}: ${money(previousRevenue)}`, change: changePercent(revenue, previousRevenue) },
            { title: 'Pedidos recibidos', value: String(completed.length), icon: ShoppingBag, color: 'blue', detail: `${period === 'today' ? 'Ayer' : 'Período anterior'}: ${previousOrders.length}`, change: changePercent(completed.length, previousOrders.length) },
            { title: 'Pedidos en curso', value: String(completed.filter(o => ['En preparación', 'Listo para entregar'].includes(o.status)).length).padStart(2, '0'), icon: Clock3, color: 'green', detail: 'Preparando algo delicioso' },
          ].map(s => <article className="stat-card" key={s.title}><div className="stat-top"><span className={`stat-icon ${s.color}`}><s.icon size={23} /></span><span className="stat-label">{s.title}</span><span className={`stat-change ${(s.change || 0) >= 0 ? 'up' : 'down'}`}>{s.change !== undefined ? `${s.change >= 0 ? '↑' : '↓'} ${Math.abs(s.change)}%` : 'EN VIVO'}</span></div><strong>{s.value}</strong><p>{s.detail}</p></article>)}</div>
          <div className="charts-grid"><section className="panel sales-chart"><div className="panel-heading"><div><h2>El ritmo de tus ventas</h2><p>Ingresos por hora · {period === 'today' ? 'hoy' : 'período seleccionado'}</p></div><span className="chart-legend"><i />Ventas</span></div><div className="chart-summary"><strong>{money(revenue)}</strong><span>en {completed.length} pedidos</span></div><div className="chart"><div className="y-axis">{[1, .75, .5, .25, 0].map(n => <span key={n}>{Math.round(maxAmount * n)}</span>)}</div><div className="plot"><div className="grid-lines">{[1, 2, 3, 4, 5].map(n => <i key={n} />)}</div><svg viewBox="0 0 900 180" preserveAspectRatio="none" role="img" aria-label="Gráfico de ingresos por hora durante el día"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ed1c2e" stopOpacity=".32" /><stop offset="100%" stopColor="#ed1c2e" stopOpacity=".01" /></linearGradient></defs><path d={chartAreaPath} fill="url(#area)" /><path d={chartLinePath} fill="none" stroke="#ed1c2e" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />{peakPoint && <><line x1={peakPoint.x} x2={peakPoint.x} y1={peakPoint.y} y2="175" stroke="#e85b62" strokeWidth="1" vectorEffect="non-scaling-stroke" /><circle cx={peakPoint.x} cy={peakPoint.y} r="6" fill="#ed1c2e" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" /></>}</svg>{peakPoint && <span className="chart-peak-label" style={{ left: `${peakPoint.x / 9}%`, top: `${peakPoint.y / 1.8}%` }}>{money(peakAmount)}</span>}<div className="x-axis">{hours.filter(h => h % 4 === 0).map(h => <span key={h}>{String(h).padStart(2, '0')}</span>)}</div></div></div></section>
            <section className="panel payments"><div className="panel-heading"><div><h2>Cada pago cuenta</h2><p>Distribución de tus ingresos</p></div><span className="payment-heading-icon"><CreditCard size={18} /></span></div><div className="payment-visual"><div className="payment-donut" style={{ background: revenue ? `conic-gradient(${paymentGradient})` : 'conic-gradient(#ece8e3 0 100%)' }}><div><strong>{money(revenue)}</strong><small>Total recibido</small></div></div><div className="payment-legend">{paymentBreakdown.map(payment => <div className="payment-legend-row" key={payment.name}><span><i style={{ background: payment.color }} />{payment.name}<small>{payment.percent}%</small></span><strong>{money(payment.total)}</strong></div>)}</div></div></section></div>
          <section className="panel dashboard-recent-panel dashboard-orders-panel"><div className="panel-heading"><div><h2>Pedidos recientes</h2><p>Últimos pedidos de tu negocio</p></div><Link className="text-link" href="/admin/ventas">Ver todos <ArrowRight size={14} /></Link></div><div className="table-scroll dashboard-orders-table"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Productos</th><th>Método de pago</th><th>Estado</th><th>Total</th><th>Fecha</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>{[...filteredOrders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 7).map(o => <tr key={o.id}><td><button className="order-link" onClick={() => setSelectedOrder(o.id)}>{o.ticket || o.id}</button></td><td className="dashboard-order-customer">{o.customer}</td><td className="dashboard-order-items" title={o.items}>{o.items}</td><td><span className={`payment-badge payment-${o.payment.toLowerCase().replace(/[^a-z]/g, '')}`}><CreditCard size={14} />{o.payment}</span></td><td><span className={`badge ${o.status === 'Entregado' ? 'success' : o.status === 'Cancelado' ? 'neutral' : o.status === 'Listo para entregar' ? 'blue-badge' : 'warning'}`}><i />{o.status}</span></td><td className="amount">{money(o.total)}</td><td>{new Date(o.date).toLocaleString('es-BO', { timeZone: 'America/La_Paz', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td><td><button className="icon-button" aria-label={`Ver pedido ${o.ticket || o.id}`} onClick={() => setSelectedOrder(o.id)}><MoreHorizontal size={18} /></button></td></tr>)}</tbody></table>{!filteredOrders.length && <div className="empty-state">No hay pedidos que coincidan con la búsqueda.</div>}</div></section>
          <div className="lower-grid dashboard-lower-grid"><section className="panel best-sellers-panel"><div className="panel-heading"><div><h2>Productos más vendidos</h2><p>Tus productos estrella en el período seleccionado</p></div><Link className="text-link" href="/admin/menu">Ver todos <ArrowRight size={14} /></Link></div><div className="bestseller-table-head"><span>#</span><span>Producto</span><span>Cantidad</span><span>Ingresos</span></div>{bestSellers.length ? bestSellers.map((item, index) => <div className="bestseller-row" key={item.name}><span className="bestseller-rank">{index + 1}</span><span className="bestseller-product">{item.product?.photoPath ? <img src={productPhotoUrl(item.product.photoPath)} alt="" /> : <span className="bestseller-thumb"><UtensilsCrossed size={15} /></span>}<strong>{item.name}</strong></span><span>{item.quantity}</span><strong>{money(item.revenue)}</strong></div>) : <div className="dashboard-empty">Todavía no hay productos vendidos en este período.</div>}</section></div>
        </>}
        {section === 'ventas' && <section className="panel"><div className="table-toolbar"><div className="search-field"><Search size={17} /><input placeholder="Buscar pedido o cliente…" aria-label="Buscar pedido o cliente" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /></div><select className="plain-select" aria-label="Filtrar estado" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option>Todos</option>{['En preparación', 'Listo para entregar', 'Entregado', 'Cancelado'].map(s => <option key={s}>{s}</option>)}</select></div>{orderTable(filteredOrders.slice((page - 1) * 10, page * 10))}<div className="pagination"><span>{filteredOrders.length} pedidos · {money(filteredOrders.filter(o => o.status !== 'Cancelado').reduce((s, o) => s + o.total, 0))}</span><div><button className="icon-button" aria-label="Página anterior" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></button><span>{page} / {Math.max(1, Math.ceil(filteredOrders.length / 10))}</span><button className="icon-button" aria-label="Página siguiente" disabled={page * 10 >= filteredOrders.length} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></button></div></div></section>}
        {section === 'menu' && <div className="menu-view-tabs" role="tablist" aria-label="Apartados del menú"><button id="products-tab" role="tab" aria-selected={menuView === 'products'} aria-controls="products-panel" onClick={() => setMenuView('products')}>Platos y productos</button><button id="categories-tab" role="tab" aria-selected={menuView === 'categories'} aria-controls="categories-panel" onClick={() => setMenuView('categories')}>Categorías</button></div>}
        {section === 'menu' && menuView === 'categories' && <MenuCategories data={data} edit={item => { setMutationError(''); setModal({ entity: 'categoryRecords', item }); }} toggle={item => update({ ...data, categoryRecords: (data.categoryRecords || []).map(c => c.id === item.id ? { ...c, active: !c.active } : c) }, item.active ? 'Categoría archivada' : 'Categoría reactivada')} remove={item => { setMutationError(''); setCatalogToDelete({ kind: 'category', id: item.id, name: item.name }); }} />}
        {section === 'menu' && menuView === 'products' && <div id="products-panel" role="tabpanel" aria-labelledby="products-tab"><div className="menu-toolbar"><div className="tabs">{['Todos', ...categories].map(c => <button key={c} className={category === c ? 'selected' : ''} onClick={() => setCategory(c)}>{c}</button>)}</div><div className="search-field"><Search size={17} /><input placeholder="Buscar producto…" aria-label="Buscar producto" value={query} onChange={e => setQuery(e.target.value)} /></div></div><div className="products-grid">{products.map(p => { const beverageTotal = data.beverageStocks.filter(stock => stock.product === p.id && (branch === 'all' || stock.branch === branch)).reduce((sum, stock) => sum + stock.freezer + stock.warehouse, 0); return <article className="product-card" key={p.id}><div className={`product-art category-${categories.indexOf(p.category) % 4}`}>{p.photoPath && <img className="product-card-photo" src={productPhotoUrl(p.photoPath)} alt={p.name} />}<span>{p.category === 'Bebidas' ? <CreditCard size={42} /> : p.category === 'Snacks' ? <ShoppingBasket size={42} /> : <UtensilsCrossed size={42} />}</span><span className={`badge ${p.active ? 'success' : 'neutral'}`}>{p.active ? 'Disponible' : 'Pausado'}</span></div><div className="product-body"><small>{p.category}</small><h2>{p.name}</h2>{p.description && <p className="product-description">{p.description}</p>}{p.category.trim().toLowerCase() === 'bebidas' && <p className="product-description"><b>Existencias{branch === 'all' ? ' (todas las sucursales)' : ''}:</b> {beverageTotal} unid.</p>}<div><strong>{money(effectivePrice(p))}{p.onSale && <del className="regular-price">{money(p.price)}</del>}</strong><div className="row-actions"><button className="edit-button" aria-label={`Editar ${p.name}`} onClick={() => { setMutationError(''); setModal({ entity: 'products', item: p }); }}><Pencil size={15} />Editar</button><button className="icon-button" aria-label={`${p.active ? 'Pausar' : 'Activar'} ${p.name}`} title={`${p.active ? 'Pausar' : 'Activar'} ${p.name}`} disabled={saving} onClick={() => update({ ...data, products: data.products.map(item => item.id === p.id ? { ...item, active: !item.active } : item) }, `Producto “${p.name}” ${p.active ? 'pausado' : 'activado'}.`)}><Power size={16} /></button><button className="icon-button danger-icon" aria-label={`Eliminar ${p.name}`} title={`Eliminar ${p.name}`} onClick={() => { setMutationError(''); setCatalogToDelete({ kind: 'product', id: p.id, name: p.name }); }}><Trash2 size={16} /></button></div></div></div></article>; })}</div>{!products.length && <div className="empty-state">No se encontraron productos. Prueba otra búsqueda o agrega uno.</div>}<p className="footnote">El menú es común a todas las sucursales. Los precios y la disponibilidad se guardan en Supabase.</p></div>}{section === 'menu' && catalogToDelete && <div className="confirm-bar" role="alert"><span><strong>¿Eliminar “{catalogToDelete.name}”?</strong> Solo se permite si no tiene ventas, inventario ni otros datos relacionados.</span>{mutationError && <p className="error-banner" role="alert">{mutationError}</p>}<button className="button" disabled={saving} onClick={() => { setCatalogToDelete(null); setMutationError(''); }}>Cancelar</button><button className="button danger-button" disabled={saving} onClick={removeCatalogItem}>{saving ? 'Eliminando…' : 'Confirmar eliminación'}</button></div>}
        {['inventario', 'sucursales'].includes(section) && <><section className="panel"><div className="table-toolbar"><div className="search-field"><Search size={17} /><input placeholder={`Buscar ${section === 'inventario' ? 'insumo' : 'sucursal'}…`} aria-label="Buscar registros" value={query} onChange={e => setQuery(e.target.value)} /></div><span className="muted">{records.length} registros</span></div><div className="table-scroll"><table><thead><tr><th>Nombre</th>{section === 'inventario' ? <><th>Sucursal</th><th>Existencias</th><th>Mínimo</th><th>Estado</th></> : <><th>Dirección</th><th>Teléfono</th><th>Estado</th></>}<th><span className="sr-only">Acciones</span></th></tr></thead><tbody>{records.map(record => <tr key={record.id}><td className="record-name">{record.name}</td>{'quantity' in record ? <><td>{branchName(record.branch)}</td><td><strong>{record.quantity}</strong> {record.unit}</td><td>{record.minimum} {record.unit}</td><td><span className={`badge ${record.quantity <= record.minimum ? 'warning' : 'success'}`}>{record.quantity <= record.minimum ? 'Stock bajo' : 'Disponible'}</span></td></> : <><td>{record.address}</td><td>{record.phone || 'Sin registrar'}</td><td><span className={`badge ${record.active ? 'success' : 'neutral'}`}>{record.active ? 'Activa' : 'Inactiva'}</span></td></>}<td><div className="row-actions"><button className="icon-button" aria-label={`Editar ${record.name}`} onClick={() => { setMutationError(''); setModal({ entity: openEntity, item: record }); }}><Pencil size={16} /></button>{'quantity' in record ? <button className="icon-button danger-icon" aria-label={`Eliminar ${record.name}`} title={`Eliminar ${record.name}`} onClick={() => { setMutationError(''); setStockToDelete(record); }}><Trash2 size={16} /></button> : <><button className="icon-button" aria-label={`${record.active ? 'Desactivar' : 'Activar'} ${record.name}`} title={`${record.active ? 'Desactivar' : 'Activar'} ${record.name}`} disabled={saving} onClick={() => toggleBranchActive(record)}><Power size={16} /></button><button className="icon-button danger-icon" aria-label={`Eliminar ${record.name}`} title={`Eliminar ${record.name}`} onClick={() => { setMutationError(''); setBranchToDelete(record); }}><Trash2 size={16} /></button></>}</div></td></tr>)}</tbody></table></div>{!records.length && <div className="empty-state">No hay registros que coincidan. Puedes agregar uno nuevo.</div>}</section>{section === 'inventario' && stockToDelete && <div className="confirm-bar" role="alert"><span><strong>¿Eliminar “{stockToDelete.name}”?</strong> Si tiene compras registradas, se conservará para proteger el historial.</span>{mutationError && <p className="error-banner" role="alert">{mutationError}</p>}<button className="button" disabled={saving} onClick={() => { setStockToDelete(null); setMutationError(''); }}>Cancelar</button><button className="button danger-button" disabled={saving} onClick={removeStock}>{saving ? 'Eliminando…' : 'Confirmar eliminación'}</button></div>}{section === 'sucursales' && branchToDelete && <div className="confirm-bar" role="alert"><span><strong>¿Eliminar “{branchToDelete.name}”?</strong> Solo se eliminará si no tiene datos relacionados. Para conservar el historial, desactívala.</span>{mutationError && <p className="error-banner" role="alert">{mutationError}</p>}<button className="button" disabled={saving} onClick={() => { setBranchToDelete(null); setMutationError(''); }}>Cancelar</button><button className="button danger-button" disabled={saving} onClick={removeBranch}>{saving ? 'Eliminando…' : 'Confirmar eliminación'}</button></div>}</>}
        {section === 'configuracion' && <AdminShiftPassword />}
        {section === 'configuracion' && <form key={refreshCount} className="panel settings-panel" onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const record = {
            name: String(fields.get('name')).trim(),
            phone: String(fields.get('phone')).trim(),
            address: String(fields.get('address')).trim(),
            message: String(fields.get('message')).trim(),
          };
          void update(data, 'Información del negocio guardada', { operation: { collection: 'settings', create: false, record } });
        }}>
          <div className="panel-heading"><div><h2>Información del negocio</h2><p>Datos que identificarán a Pollos Roly en tus comprobantes.</p></div><Store size={22} className="muted" /></div>
          <div className="settings-fields">
            <label>Nombre del negocio<input name="name" required maxLength={80} defaultValue={data.settings.name} disabled={saving} /></label>
            <label>Teléfono de contacto<input name="phone" type="tel" maxLength={30} defaultValue={data.settings.phone} placeholder="Ej. 70000000" disabled={saving} /></label>
            <label className="full">Dirección<input name="address" maxLength={200} defaultValue={data.settings.address} placeholder="Dirección de tu negocio" disabled={saving} /></label>
            <label className="full">Mensaje de agradecimiento<textarea name="message" maxLength={200} defaultValue={data.settings.message} rows={3} disabled={saving} /></label>
          </div>
          {mutationError && <div className="error-banner" role="alert">{mutationError}</div>}
          <div className="form-footer"><span>Moneda: Bolivianos (Bs) · Zona horaria: Bolivia</span>
            <button className="button primary" type="submit" disabled={saving}><Check size={17} />Guardar cambios</button>
          </div>
        </form>}
        <footer className="footer"><span><b>pollos roly</b> · Hecho para tu negocio</span><span>Administración · v0.1</span></footer>
      </main>
    </div>
    {notice && <div role="status" className="toast"><Check size={18} />{notice}</div>}
    <dialog ref={dialogRef} aria-labelledby="dialog-title" className={`modal ${modal?.entity === 'products' ? 'product-modal' : ''}`} onCancel={e => { if (saving) { e.preventDefault(); return; } setModal(null); setSelectedOrder(null); }} onClick={e => { if (!saving && e.target === e.currentTarget) { setModal(null); setSelectedOrder(null); } }}>
      <div className="modal-heading"><div><p className="eyebrow">POLLOS ROLY</p><h2 id="dialog-title">{modal ? `${modal.item ? 'Editar' : 'Agregar'} ${entityNames[modal.entity]}` : `Pedido ${order?.ticket || order?.id || ''}`}</h2></div><button className="icon-button" disabled={saving} aria-label="Cerrar diálogo" onClick={() => { setModal(null); setSelectedOrder(null); }}><X size={21} /></button></div>
      {modal?.entity === 'products' && <ProductEditor key={modal.item?.id || 'new-product'} product={modal.item as Product | undefined} categories={categories} saving={saving} error={mutationError} cancel={() => setModal(null)} save={async (product, photo) => {
        const exists = data.products.some(p => p.id === product.id);
        const next = { ...data, products: exists ? data.products.map(p => p.id === product.id ? product : p) : [...data.products, product] };
        const ok = await update(next, 'Producto guardado correctamente', photo ? { product, photo } : undefined);
        if (ok) setModal(null);
        return ok;
      }} />}
      {modal && modal.entity !== 'products' && <form key={modal.item?.id || modal.entity} onSubmit={saveEntity} className="entity-form"><label>Nombre<input name="name" autoFocus required maxLength={modal.entity === 'categoryRecords' ? 80 : 100} defaultValue={modal.item?.name} /></label>
        {['employees', 'stock'].includes(modal.entity) && <label>Sucursal<select name="branch" required defaultValue={(modal.item as Stock | Employee)?.branch || data.branches[0]?.id}>{data.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
        {modal.entity === 'stock' && <><div className="form-columns"><label>Cantidad actual<input name="quantity" type="number" min="0" max="1000000" step="0.01" required defaultValue={(modal.item as Stock)?.quantity ?? 0} /></label><label>Stock mínimo<input name="minimum" type="number" min="0" max="1000000" step="0.01" required defaultValue={(modal.item as Stock)?.minimum ?? 5} /></label></div><label>Unidad<select name="unit" defaultValue={(modal.item as Stock)?.unit || 'unidades'}>{['unidades', 'kg', 'litros', 'paquetes'].map(u => <option key={u}>{u}</option>)}</select></label><p className="footnote">Ajuste manual de existencias por sucursal. Las compras actualizan estas cantidades automáticamente.</p></>}
        {modal.entity === 'employees' && <label>Rol<select name="role" defaultValue={(modal.item as Employee)?.role || 'Cajero'}>{['Administrador', 'Supervisor', 'Cajero', 'Cocinero', 'Mesero', 'Repartidor', 'Limpieza'].map(r => <option key={r}>{r}</option>)}</select></label>}
        {modal.entity === 'branches' && <label>Dirección<input name="address" required maxLength={200} defaultValue={(modal.item as Branch)?.address} /></label>}
        {['branches', 'employees'].includes(modal.entity) && <label>Teléfono<input name="phone" type="tel" maxLength={30} defaultValue={(modal.item as Branch | Employee)?.phone} /></label>}
        {modal.entity !== 'stock' && <label className="checkbox-label"><input type="checkbox" name="active" defaultChecked={modal.item ? (modal.item as Product).active : true} />Activo</label>}
        <div className="entity-save-error">{mutationError && <p className="error-banner" role="alert">{mutationError}</p>}</div><div className="modal-footer"><button type="button" className="button" onClick={() => setModal(null)}>Cancelar</button><button type="submit" className="button primary"><Check size={17} />Guardar {entityNames[modal.entity]}</button></div>
      </form>}
      {order && <div className="order-detail"><div className="detail-line"><span>Cliente</span><strong>{order.customer}</strong></div><div className="detail-line"><span>Sucursal</span><strong>{branchName(order.branch)}</strong></div><div className="detail-line"><span>Fecha</span><strong>{new Date(order.date).toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}</strong></div><div className="order-items">{order.items}</div><div className="detail-line"><span>Pago con {order.payment}</span><strong>{money(order.total)}</strong></div><label>Estado del pedido<select value={order.status} onChange={e => update({ ...data, orders: data.orders.map(o => o.id === order.id ? { ...o, status: e.target.value } : o) }, 'Estado del pedido actualizado')}>{['En preparación', 'Listo para entregar', 'Entregado', 'Cancelado'].map(s => <option key={s}>{s}</option>)}</select></label><p className="footnote">Los cambios se guardan en Supabase. Cancelar devuelve los snacks y no se permite en turnos cerrados.</p></div>}
    </dialog>
  </div>;

  function orderTable(list: Data['orders']) {
    return <div className="table-scroll"><table><thead><tr><th>Pedido / cliente</th><th>Hora</th><th>Pago</th><th>Total</th><th>Estado</th><th><span className="sr-only">Detalle</span></th></tr></thead><tbody>{list.map(o => <tr key={o.id}><td><button className="order-link" onClick={() => setSelectedOrder(o.id)}>{o.ticket || o.id}</button><small className="customer-name">{o.customer}</small></td><td>{new Date(o.date).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', timeZone: 'America/La_Paz' })}</td><td>{o.payment}</td><td className="amount">{money(o.total)}</td><td><span className={`badge ${o.status === 'Entregado' ? 'success' : o.status === 'Cancelado' ? 'neutral' : o.status === 'Listo para entregar' ? 'blue-badge' : 'warning'}`}><i />{o.status}</span></td><td><button className="icon-button" aria-label={`Ver pedido ${o.id}`} onClick={() => setSelectedOrder(o.id)}><MoreHorizontal size={18} /></button></td></tr>)}</tbody></table>{!list.length && <div className="empty-state">No hay pedidos para estos filtros.</div>}</div>;
  }
}

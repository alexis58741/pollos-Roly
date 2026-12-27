'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowDownUp, Ban, Bell, ChefHat, Check, CircleDollarSign, Clock3, ConciergeBell, Drumstick, Flame, Grid2X2, History, LogOut, Minus, Package, Pencil, Plus, Popcorn, Printer, QrCode, RefreshCw, Search, ShoppingBag, Store, CupSoda, Wallet, X, Sun, Moon } from 'lucide-react';
import ConfirmSignOutForm from './ConfirmSignOutForm';
import BeverageAlerts from './BeverageAlerts';
import InstallAppButton from './InstallAppButton';
import { addIndividualPiecesToStock, addWholeChickensToStock, cancelCashierOrder, CashierNotice, CashierOrder, CashierProduct, CashierSnapshot, closeCashierShift, loadCashierData, loadCashierNotices, openCashierShift, registerCashierSale, removeIndividualPiecesFromStock, updateCashierOrder } from '../app/cajero/actions';
import { chickenPieceLimits, chickenPiecesFor, chickenPreparations, customizationLabel as choiceSummary } from '../lib/chicken-customization';
import type { ChickenCustomization, ChickenCut, ChickenPiece, ChickenPreparation } from '../lib/chicken-customization';
import { productPhotoUrl } from '../lib/products';
import { orderServices } from '../lib/order-service';
import type { OrderService } from '../lib/order-service';

const money = (value: number) => `Bs ${value.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type CartLine = { productId: string; quantity: number; customizations?: ChickenCustomization[] };
type Panel = 'venta' | 'caja';
type PaymentMethod = 'Efectivo' | 'QR' | 'Mixto';
type MixedPayment = { Efectivo: string; QR: string };
type PaymentField = 'cashGiven' | 'digitalReceived' | keyof MixedPayment;
type PrintPreview = { title: string; style: string; body: string; pages: [string, string] };
const amountValue = (value: string) => Number(value.replace(',', '.')) || 0;
const chickenQuantity = (value: string) => Number(value.replace(',', '.'));
const validChickenQuantity = (value: string) => Number.isFinite(chickenQuantity(value)) && chickenQuantity(value) >= 0 && chickenQuantity(value) <= 10000 && Number.isInteger(chickenQuantity(value) * 2);
const pieceQuantity = (value: string) => Number(value.replace(',', '.'));
const validPieceQuantity = (value: string) => Number.isFinite(pieceQuantity(value)) && pieceQuantity(value) >= 0 && pieceQuantity(value) <= 10000 && Number.isInteger(pieceQuantity(value));
const pieceNames: ChickenPiece[] = ['Ala', 'Pechuga', 'Contra', 'Pierna'];

export default function CashierApp() {
  const [lightMode, setLightMode] = useState(true);
  const [data, setData] = useState<CashierSnapshot | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>('venta');
  const [category, setCategory] = useState('Todos');
  const [productQuery, setProductQuery] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customizingProductId, setCustomizingProductId] = useState<string | null>(null);
  const [editingCustomizationIndex, setEditingCustomizationIndex] = useState<number | null>(null);
  const [selectedCuts, setSelectedCuts] = useState<ChickenCut[]>([]);
  const [selectedAccompaniments, setSelectedAccompaniments] = useState<ChickenCustomization['accompaniments']>(['Arroz', 'Fideo', 'Papa']);
  const [customer, setCustomer] = useState('');
  const [orderService, setOrderService] = useState<OrderService>('Mesa');
  const [chickenStockOpen, setChickenStockOpen] = useState(false);
  const [individualPiecesOpen, setIndividualPiecesOpen] = useState(false);
  const [removePiecesOpen, setRemovePiecesOpen] = useState(false);
  const [broasterCount, setBroasterCount] = useState('0');
  const [espiedoCount, setEspiedoCount] = useState('0');
  const [individualPreparation, setIndividualPreparation] = useState<ChickenPreparation>('Broaster');
  const [individualPieceCounts, setIndividualPieceCounts] = useState<Record<ChickenPiece, string>>({ Ala: '0', Pechuga: '0', Contra: '0', Pierna: '0' });
  const [removePreparation, setRemovePreparation] = useState<ChickenPreparation>('Broaster');
  const [removePieceCounts, setRemovePieceCounts] = useState<Record<ChickenPiece, string>>({ Ala: '0', Pechuga: '0', Contra: '0', Pierna: '0' });
  const [method, setMethod] = useState('Mixto');
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [historyFilter, setHistoryFilter] = useState('Todos');
  const [historyQuery, setHistoryQuery] = useState('');
  const [salesTab, setSalesTab] = useState<'current' | 'history'>('current');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [printPreview, setPrintPreview] = useState<PrintPreview | null>(null);
  const [cashGiven, setCashGiven] = useState('');
  const [digitalReceived, setDigitalReceived] = useState('');
  const [mixedPayment, setMixedPayment] = useState<MixedPayment>({ Efectivo: '', QR: '' });
  const [activePaymentField, setActivePaymentField] = useState<PaymentField>('cashGiven');
  const [notices, setNotices] = useState<CashierNotice[]>([]);
  const [noticeError, setNoticeError] = useState('');
  const [noticePanelOpen, setNoticePanelOpen] = useState(false);
  const [readingNotice, setReadingNotice] = useState<CashierNotice | null>(null);
  const [activeNotice, setActiveNotice] = useState<CashierNotice | null>(null);
  const noticesDialog = useRef<HTMLDialogElement>(null);
  const seenNoticeIds = useRef<Set<string> | null>(null);

  const refresh = useCallback(async () => {
    const result = await loadCashierData();
    if (result.data) { setData(result.data); setError(''); }
    else setError(result.error || 'No se pudieron cargar los datos del cajero.');
  }, []);
  useEffect(() => { try { setLightMode(window.localStorage.getItem('pollos-roly-cashier-theme') !== 'dark'); } catch {} }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 1000);
    return () => window.clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    let mounted = true;
    const pollNotices = async () => {
      const result = await loadCashierNotices();
      if (!mounted) return;
      if (!result.notices) { setNoticeError(result.error || 'No se pudieron cargar los avisos.'); return; }
      setNoticeError('');
      setNotices(result.notices);
      if (seenNoticeIds.current === null) {
        let saved: string[] = [];
        try { saved = JSON.parse(localStorage.getItem('pollos-roly-seen-notices') || '[]') as string[]; } catch { /* El almacenamiento local puede estar desactivado. */ }
        seenNoticeIds.current = new Set(saved);
      }
      const seen = seenNoticeIds.current;
      const unseen = result.notices.filter(notice => !seen.has(notice.id));
      if (unseen.length) {
        setActiveNotice(unseen[0]);
        for (const notice of unseen) seen.add(notice.id);
        try { localStorage.setItem('pollos-roly-seen-notices', JSON.stringify([...seen].slice(-100))); } catch { /* La ventana temporal igual muestra el aviso. */ }
      }
    };
    void pollNotices();
    const timer = window.setInterval(() => { void pollNotices(); }, 3000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!activeNotice) return;
    const timer = window.setTimeout(() => setActiveNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [activeNotice]);
  useEffect(() => {
    const dialog = noticesDialog.current;
    if (!dialog) return;
    if (noticePanelOpen && !dialog.open) dialog.showModal();
    if (!noticePanelOpen && dialog.open) dialog.close();
  }, [noticePanelOpen, Boolean(data)]);
  useEffect(() => {
    if (data?.shift) setCounted(data.expectedCash.toFixed(2));
    else setCounted('');
  }, [data?.shift?.id, data?.expectedCash]);

  const categories = useMemo(() => ['Todos', ...new Set(data?.products.map(p => p.category) || [])], [data?.products]);
  const alertBranches = useMemo(() => data ? [{ id: data.branchId, name: data.branchName }] : [], [data?.branchId, data?.branchName]);
  const products = useMemo(() => (data?.products || []).filter(p =>
    (category === 'Todos' || p.category === category) &&
    p.name.toLocaleLowerCase('es').includes(productQuery.trim().toLocaleLowerCase('es')),
  ), [data?.products, category, productQuery]);
  const cartProducts = cart.flatMap(line => { const product = data?.products.find(p => p.id === line.productId); return product ? [{ ...product, quantity: line.quantity, customizations: line.customizations || [] }] : []; });
  const isInternalOrder = orderService === 'Consumo interno';
  const total = isInternalOrder ? 0 : cartProducts.reduce((sum, item) => sum + (item.onSale && item.salePrice != null ? item.salePrice : item.price) * item.quantity, 0);
  const soldProducts = useMemo(() => {
    const totals = new Map<string, { quantity: number; subtotal: number }>();
    for (const order of data?.recentOrders || []) if (order.status !== 'Cancelado' && order.service !== 'Consumo interno') for (const line of order.lines) {
      const previous = totals.get(line.name) || { quantity: 0, subtotal: 0 };
      totals.set(line.name, { quantity: previous.quantity + line.quantity, subtotal: previous.subtotal + line.subtotal });
    }
    return [...totals.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.quantity - a.quantity);
  }, [data?.recentOrders]);
  const filteredHistory = (data?.recentOrders || []).filter(order =>
    (historyFilter === 'Todos' || (historyFilter === 'Anuladas' ? order.status === 'Cancelado' : order.status !== 'Cancelado')) &&
    `${order.ticket} ${order.customer}`.toLocaleLowerCase('es').includes(historyQuery.toLocaleLowerCase('es')),
  );
  const completedCount = (data?.recentOrders || []).filter(order => order.status !== 'Cancelado').length;
  const cancelledCount = (data?.recentOrders || []).filter(order => order.status === 'Cancelado').length;
  const editingOrder = data?.recentOrders.find(order => order.id === editingOrderId);
  const serviceLocked = (service: OrderService) => !!editingOrder &&
    (editingOrder.service === 'Consumo interno') !== (service === 'Consumo interno');
  const customizingProduct = data?.products.find(product => product.id === customizingProductId);
  const availableCuts = customizingProduct ? chickenPiecesFor(customizingProduct.name, customizingProduct.pieceType) : [];
  const { min: minCuts, max: maxCuts, perPiece } = chickenPieceLimits(customizingProduct?.name ?? '', availableCuts);
  const canAddChicken = selectedCuts.length >= minCuts && selectedCuts.length <= maxCuts;

  function openChickenCustomization(product: CashierProduct, existingChoice?: ChickenCustomization, customizationIndex: number | null = null) {
    setCustomizingProductId(product.id);
    setEditingCustomizationIndex(customizationIndex);
    if (existingChoice) {
      const cuts: ChickenCut[] = 'cuts' in existingChoice
        ? existingChoice.cuts
        : (existingChoice.pieces ?? (existingChoice.piece ? [existingChoice.piece] : [])).map(piece => ({ piece, preparation: existingChoice.preparation === 'Broaster' ? 'Broaster' as const : 'Brasa' as const }));
      setSelectedCuts(cuts);
      setSelectedAccompaniments(existingChoice.accompaniments);
    } else {
      setSelectedCuts([]);
      setSelectedAccompaniments(['Arroz', 'Fideo', 'Papa']);
    }
  }

  function editCartCustomization(productId: string, customizationIndex: number) {
    const product = data?.products.find(item => item.id === productId);
    const choice = cart.find(line => line.productId === productId)?.customizations?.[customizationIndex];
    if (product && choice) openChickenCustomization(product, choice, customizationIndex);
  }

  function toggleCut(cut: ChickenCut) {
    setSelectedCuts(current => {
      const previous = current.find(item => item.piece === cut.piece);
      if (!previous) return current.length < maxCuts ? [...current, cut] : current;
      if (previous.preparation === cut.preparation) return current.filter(item => item !== previous);
      return current.map(item => item === previous ? cut : item);
    });
  }

  function changeCutQuantity(cut: ChickenCut, amount: -1 | 1) {
    setSelectedCuts(current => {
      if (amount > 0) {
        if (current.length >= maxCuts) return current;
        const pieceCount = current.filter(item => item.piece === cut.piece).length;
        return pieceCount < perPiece ? [...current, cut] : current;
      }
      const index = current.findIndex(item => item.piece === cut.piece && item.preparation === cut.preparation);
      return index < 0 ? current : current.filter((_, position) => position !== index);
    });
  }

  function chooseAllCuts(preparation: ChickenCut['preparation']) {
    const piecesPerType = Math.floor(maxCuts / availableCuts.length);
    const extraPieces = maxCuts % availableCuts.length;
    setSelectedCuts(availableCuts.flatMap((piece, index) => Array.from({ length: Math.min(perPiece, piecesPerType + (index < extraPieces ? 1 : 0)) }, () => ({ piece, preparation }))));
  }

  function add(productId: string) {
    const product = data?.products.find(p => p.id === productId);
    if (product?.requiresChoices) { openChickenCustomization(product); return; }
    setCart(lines => {
      const existing = lines.find(line => line.productId === productId);
      const originalQuantity = editingOrder?.lines.find(line => line.productId === productId)?.quantity || 0;
      const available = (product?.stock || 0) + originalQuantity;
      if (product?.tracksStock && (existing?.quantity || 0) >= available) return lines;
      return existing ? lines.map(line => line.productId === productId ? { ...line, quantity: line.quantity + 1 } : line) : [...lines, { productId, quantity: 1 }];
    });
  }

  function addChickenChoice(service: OrderService) {
    if (!customizingProduct) return;
    if (!canAddChicken) return;
    setOrderService(service);
    const preparation = selectedCuts[0].preparation;
    const choice: ChickenCustomization = maxCuts <= 2 && selectedCuts.every(cut => cut.preparation === preparation)
      ? { pieces: selectedCuts.map(cut => cut.piece), preparation, accompaniments: selectedAccompaniments }
      : { cuts: selectedCuts, accompaniments: selectedAccompaniments };
    setCart(lines => {
      const existing = lines.find(line => line.productId === customizingProduct.id);
      const original = existing?.customizations || [];
      if (editingCustomizationIndex !== null && existing) {
        return lines.map(line => line.productId === customizingProduct.id
          ? { ...line, customizations: original.map((current, index) => index === editingCustomizationIndex ? choice : current) }
          : line);
      }
      return existing
        ? lines.map(line => line.productId === customizingProduct.id ? { ...line, quantity: line.quantity + 1, customizations: [...original, choice] } : line)
        : [...lines, { productId: customizingProduct.id, quantity: 1, customizations: [choice] }];
    });
    setCustomizingProductId(null);
    setEditingCustomizationIndex(null);
  }

  function changeQuantity(productId: string, amount: -1 | 1) {
    const product = data?.products.find(p => p.id === productId);
    const originalQuantity = editingOrder?.lines.find(line => line.productId === productId)?.quantity || 0;
    const available = (product?.stock || 0) + originalQuantity;
    setCart(lines => lines.flatMap(line => {
      if (line.productId !== productId) return [line];
      const quantity = line.quantity + amount;
      if (quantity <= 0) return [];
      if (amount > 0 && product?.tracksStock && quantity > available) return [line];
      if (product?.requiresChoices || line.customizations?.length) {
        const customizations = line.customizations ?? [];
        if (amount < 0) return [{ ...line, quantity, customizations: customizations.slice(0, -1) }];
        const lastChoice = customizations[customizations.length - 1];
        if (!lastChoice) return [line];
        return [{ ...line, quantity, customizations: [...customizations, lastChoice] }];
      }
      return [{ ...line, quantity }];
    }));
  }

  function beginEdit(order: CashierOrder) {
    if (!shift || order.status === 'Cancelado') return;
    setEditingOrderId(order.id);
    setOrderService(order.service ?? 'Mesa');
    setCart(order.lines.map(line => ({ productId: line.productId, quantity: line.quantity, ...(line.customizations.length ? { customizations: line.customizations } : {}) })));
    setCustomer(order.customer === 'Cliente de mostrador' ? '' : order.customer);
    setMethod(['Efectivo', 'QR', 'Mixto'].includes(order.payment) ? order.payment : 'Efectivo');
    setSalesTab('current');
  }

  function buildTicketPreview(order: CashierOrder): PrintPreview | null {
    if (!data) return null;
    const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    const orderNumber = escape(order.ticket.replace(/^R-0*/, ''));
    const date = new Date(order.date).toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
    const service = escape(order.service || 'Mostrador').toUpperCase();
    const unitAmount = (line: CashierOrder['lines'][number]) => line.quantity ? line.subtotal / line.quantity : 0;
    const kitchenItems = order.lines.map(line => `<article class="kitchen-item"><div class="kitchen-product"><b>${line.quantity}x ${escape(line.name)}</b></div><strong class="kitchen-service">${service}</strong>${line.customizations.map(choice => `<div class="kitchen-note">${escape(choiceSummary(choice))}</div>`).join('')}</article>`).join('');
    const customerRows = order.lines.map(line => `<tr><td>${line.quantity}</td><td>${escape(line.name)}${line.customizations.map(choice => `<small>${escape(choiceSummary(choice))}</small>`).join('')}</td><td>${unitAmount(line).toFixed(2)}</td><td>${line.subtotal.toFixed(2)}</td></tr>`).join('');
    const style = `@page{size:80mm auto;margin:0}*{box-sizing:border-box}.cashier-print-sheet{width:72mm;margin:0 auto;font:700 11px Arial,sans-serif;color:#111;background:#fff}.cashier-print-page{width:72mm;margin:0 auto;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid}.cashier-print-page:last-child{break-after:auto;page-break-after:auto}.receipt-border{border:1px dashed #222;padding:3mm 2.5mm}.receipt-number{text-align:center;font-size:24px;font-weight:900;line-height:1.1}.receipt-date{text-align:center;font-size:9px;margin-top:2mm}.receipt-rule{border-top:1px dashed #222;margin:2.5mm 0}.receipt-title{text-align:center;font-size:14px;font-weight:900}.receipt-business{text-align:center;font-size:13px;font-weight:900}.receipt-meta{text-align:center;font-size:9px;line-height:1.5}.receipt-columns{display:grid;grid-template-columns:11mm 1fr;gap:2mm;font-size:9px;font-weight:900}.kitchen-item{padding:2mm 0;border-bottom:1px dashed #222}.kitchen-product{font-size:13px}.kitchen-service{text-align:center;display:block;font-size:12px;margin-top:1.5mm}.kitchen-note{text-align:center;font-size:10px;font-style:italic;font-weight:700;margin-top:1mm}.receipt-footer{text-align:center;font-size:9px;margin-top:2mm}.customer-heading{text-align:center;font-size:20px;font-weight:900}.customer-business{text-align:center;font-size:14px;font-weight:900;letter-spacing:.3px}.customer-contact{text-align:center;font-size:9px;line-height:1.4}.customer-info{font-size:9px;line-height:1.6;margin:2mm 0}.customer-info div{display:flex;justify-content:space-between;gap:3mm}.customer-table{width:100%;border-collapse:collapse;font-size:9px}.customer-table th{text-align:left;border-top:1px dashed #222;border-bottom:1px dashed #222;padding:1.5mm 0;font-size:8px}.customer-table td{padding:1.5mm 0;vertical-align:top;border-bottom:1px dashed #aaa}.customer-table th:nth-child(1),.customer-table td:nth-child(1){width:8mm}.customer-table th:nth-child(3),.customer-table td:nth-child(3),.customer-table th:nth-child(4),.customer-table td:nth-child(4){text-align:right;white-space:nowrap}.customer-table small{display:block;font-size:8px;font-weight:600}.customer-service{text-align:center;font-size:11px;font-weight:900;padding:2mm 0}.customer-total{display:flex;justify-content:space-between;align-items:center;border-top:1px dashed #222;border-bottom:1px dashed #222;padding:2mm 0;margin-top:2mm;font-size:15px;font-weight:900}.customer-thanks{text-align:center;font-size:9px;margin-top:2mm}`;
    const kitchenTicket = `<section class="receipt-border"><div class="receipt-number">#${orderNumber}</div><div class="receipt-date">${date}</div><div class="receipt-rule"></div><div class="receipt-columns"><span>CANT</span><span>PRODUCTO</span></div>${kitchenItems}<div class="receipt-rule"></div><div class="receipt-footer">${escape(data.businessName)}</div></section>`;
    const customerTicket = `<section class="receipt-border"><div class="customer-heading">Ticket #${orderNumber}</div><div class="customer-business">${escape(data.businessName).toUpperCase()}</div><div class="receipt-rule"></div><div class="customer-contact">${escape(data.branchName)}</div><div class="customer-info"><div><span>Fecha</span><b>${date}</b></div><div><span>Cajero</span><b>${escape(data.profileName)}</b></div><div><span>Sucursal</span><b>${escape(data.branchName)}</b></div><div><span>Cliente</span><b>${escape(order.customer || 'Mostrador')}</b></div></div><table class="customer-table"><thead><tr><th>CT</th><th>PRODUCTO</th><th>P/U</th><th>TOTAL</th></tr></thead><tbody>${customerRows}<tr><td colspan="4" class="customer-service">${service}</td></tr></tbody></table><div class="customer-total"><span>TOTAL</span><strong>${money(order.total)}</strong></div><div class="customer-thanks">¡Gracias por su compra!</div></section>`;
    const body = `<div class="cashier-print-page">${kitchenTicket}</div><div class="cashier-print-page">${customerTicket}</div>`;
    const printLayoutStyle = `@media print{.cashier-page>*{display:none!important}.cashier-page>.cashier-print-preview{display:block!important;position:static!important;padding:0!important;background:#fff!important}.cashier-print-sheet>div{width:72mm!important;min-height:0!important;margin:0 auto!important;padding:0!important;background:#fff!important;box-shadow:none!important}.cashier-print-page{width:72mm!important;margin:0!important;padding:0!important;break-after:page!important;page-break-after:always!important;break-inside:avoid!important;page-break-inside:avoid!important}.cashier-print-page:last-child{break-after:auto!important;page-break-after:auto!important}}`;
    const screenLayoutStyle = `.cashier-print-sheet>div{background:transparent!important;padding:0!important;box-shadow:none!important}.cashier-print-page{background:#fff;padding:4mm 0;margin:0 auto 18px;box-shadow:0 2px 14px #11182718}.cashier-print-page:last-child{margin-bottom:0}`;
    const centeredBrandStyle = `.cashier-print-sheet .center,.cashier-print-sheet .brand{display:block!important;width:100%!important;text-align:center!important}`;
    const printPageBreakStyle = `@media print{.cashier-print-page{display:block!important;break-after:auto!important;page-break-after:auto!important}.cashier-print-page+.cashier-print-page{break-before:page!important;page-break-before:always!important}}`;
    const lineCount = order.lines.reduce((totalLines, line) => totalLines + 1 + line.customizations.length, 0);
    const pageHeightMm = Math.min(300, Math.max(100, 80 + lineCount * 8));
    const customerCompactStyle = `.customer-heading{font-size:18px}.customer-business{font-size:13px}.customer-info{line-height:1.45;margin:1.5mm 0}.customer-table th,.customer-table td{padding:1mm 0}.customer-total{margin-top:1mm;padding:1.5mm 0}.customer-thanks{margin-top:1mm}`;
    const ticketFitStyle = `.cashier-print-page{overflow:visible!important}.receipt-border{break-inside:avoid!important;page-break-inside:avoid!important}.kitchen-item{break-inside:avoid!important;page-break-inside:avoid!important}`;
    const printSizeStyle = `@page{size:80mm ${pageHeightMm}mm;margin:0}.cashier-print-page{min-height:${pageHeightMm}mm}`;
    return { title: `Comprobantes ${order.ticket}`, style: `${style}${screenLayoutStyle}${centeredBrandStyle}${printLayoutStyle}${printPageBreakStyle}${customerCompactStyle}${ticketFitStyle}${printSizeStyle}`, body, pages: [kitchenTicket, customerTicket] };
  }

  function printTicket(order: CashierOrder) {
    const preview = buildTicketPreview(order);
    if (preview) setPrintPreview(preview);
  }

  function closePrintPreview() {
    document.getElementById('pollos-roly-print-root')?.remove();
    document.body.classList.remove('pollos-roly-printing');
    setPrintPreview(null);
  }

  function printReceiptPages() {
    if (!printPreview) return;
    const preview = printPreview;
    document.getElementById('pollos-roly-print-root')?.remove();
    const root = document.createElement('div');
    root.id = 'pollos-roly-print-root';
    document.body.classList.add('pollos-roly-printing');
    document.body.appendChild(root);
    const cleanup = () => {
      window.removeEventListener('afterprint', afterPrint);
      closePrintPreview();
    };
    root.innerHTML = `<style>${preview.style}</style><div class="cashier-print-page">${preview.pages[0]}</div><div class="cashier-print-page">${preview.pages[1]}</div>`;
    const measurementStyle = document.createElement('style');
    measurementStyle.textContent = '.cashier-print-page{padding:0!important;margin:0!important;box-shadow:none!important}';
    root.appendChild(measurementStyle);
    const afterPrint = () => {
      cleanup();
    };
    window.addEventListener('afterprint', afterPrint);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const pages = [...root.querySelectorAll<HTMLElement>('.cashier-print-page')];
      const tallestPagePx = Math.max(...pages.map(page => page.scrollHeight), 0);
      const pageHeightMm = Math.max(80, Math.ceil(tallestPagePx * 25.4 / 96 + 2));
      const measuredSizeStyle = document.createElement('style');
      measuredSizeStyle.textContent = `@page{size:80mm ${pageHeightMm}mm!important;margin:0!important}.cashier-print-page{min-height:${pageHeightMm}mm!important}`;
      root.appendChild(measuredSizeStyle);
      window.print();
    }));
  }


  async function submit(action: () => Promise<{ ok: boolean; error?: string; orderId?: string; result?: { data?: CashierSnapshot; error?: string } }>, success: string, onSuccess?: (result: { ok: boolean; orderId?: string; result?: { data?: CashierSnapshot; error?: string } }) => void) {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await action();
      if (!result.ok) { setError(result.error || 'No se pudo guardar.'); return false; }
      if (result.result?.data) setData(result.result.data);
      else if (result.result?.error) setError(`Se guardó, pero no se pudo actualizar la pantalla: ${result.result.error}`);
      setMessage(success);
      onSuccess?.(result);
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar.'); }
    finally { setBusy(false); }
    return false;
  }

  function openPaymentDialog() {
    if (isInternalOrder) {
      confirmPayment();
      return;
    }
    const mode = (editingOrder?.payment === 'Mixto' ? 'Mixto' : method) as PaymentMethod;
    setMethod(mode);
    setMixedPayment({ Efectivo: '', QR: '' });
    setCashGiven('');
    setDigitalReceived('');
    setActivePaymentField(mode === 'Mixto' ? 'Efectivo' : mode === 'Efectivo' ? 'cashGiven' : 'digitalReceived');
    setPaymentOpen(true);
  }

  function setPaymentMode(value: PaymentMethod) {
    setMethod(value);
    setMixedPayment({ Efectivo: '', QR: '' });
    setCashGiven('');
    setDigitalReceived('');
    setActivePaymentField(value === 'Mixto' ? 'Efectivo' : value === 'Efectivo' ? 'cashGiven' : 'digitalReceived');
  }

  function writePaymentField(value: string) {
    if (activePaymentField === 'cashGiven') setCashGiven(value);
    else if (activePaymentField === 'digitalReceived') setDigitalReceived(value);
    else setMixedPayment(current => ({ ...current, [activePaymentField]: value }));
  }

  function pressPaymentKey(key: string) {
    const current = activePaymentField === 'cashGiven' ? cashGiven : activePaymentField === 'digitalReceived' ? digitalReceived : mixedPayment[activePaymentField];
    if (key === '⌫') { writePaymentField(current.slice(0, -1)); return; }
    if (key === '.' && current.includes('.')) return;
    writePaymentField(`${current}${key}`);
  }

  function addQuickPayment(amount: number) {
    const current = activePaymentField === 'cashGiven' ? cashGiven : activePaymentField === 'digitalReceived' ? digitalReceived : mixedPayment[activePaymentField];
    writePaymentField((amountValue(current) + amount).toFixed(2));
  }

  function autoDividePayment() {
    const totalCents = Math.round(total * 100);
    const cashCents = Math.floor(totalCents / 2);
    const qrCents = totalCents - cashCents;
    const cash = (cashCents / 100).toFixed(2);
    setMixedPayment({ Efectivo: cash, QR: (qrCents / 100).toFixed(2) });
    setCashGiven(cash);
    setActivePaymentField('Efectivo');
  }
  function fillExactPayment() {
    if (method === 'Efectivo') { setCashGiven(total.toFixed(2)); return; }
    if (method === 'QR') { setDigitalReceived(total.toFixed(2)); return; }
    const target = activePaymentField === 'QR' ? 'QR' : 'Efectivo';
    const other = target === 'QR' ? 'Efectivo' : 'QR';
    const exact = Math.max(0, total - amountValue(mixedPayment[other]));
    setMixedPayment(current => ({ ...current, [target]: exact.toFixed(2) }));
    setCashGiven((target === 'Efectivo' ? exact : amountValue(mixedPayment.Efectivo)).toFixed(2));
  }

  const splitTotal = Object.values(mixedPayment).reduce((sum, amount) => sum + amountValue(amount), 0);
  const cashApplied = method === 'Mixto' ? amountValue(mixedPayment.Efectivo) : method === 'Efectivo' ? total : 0;
  const changeAmount = Math.max(0, amountValue(cashGiven) - cashApplied);
  const paymentItems = method === 'Mixto'
    ? (['Efectivo', 'QR'] as const).flatMap(key => amountValue(mixedPayment[key]) > 0 ? [{ method: key, amount: Number(amountValue(mixedPayment[key]).toFixed(2)) }] : [])
    : [{ method, amount: Number(total.toFixed(2)) }];
  const paymentMatchesTotal = method === 'Mixto'
    ? Math.round(splitTotal * 100) === Math.round(total * 100) && paymentItems.length > 1 && amountValue(cashGiven) >= cashApplied
    : method === 'Efectivo' ? amountValue(cashGiven) >= total : Math.round(amountValue(digitalReceived) * 100) === Math.round(total * 100);

  function confirmPayment() {
    if (!shift || (!isInternalOrder && !paymentMatchesTotal) || !cart.length || busy) return;
    const input = { customer, service: orderService, items: cart, payments: isInternalOrder ? [] : paymentItems };
    const action = editingOrder
      ? () => updateCashierOrder({ orderId: editingOrder.id, ...input })
      : () => registerCashierSale({ shiftId: shift.id, ...input });
    const success = editingOrder ? 'Pedido actualizado.' : isInternalOrder ? 'Consumo interno registrado sin cobro.' : 'Venta registrada correctamente.';
    void submit(action, success, result => {
      const orders = result.result?.data?.recentOrders || [];
      const savedOrder = orders.find(order => order.id === result.orderId);
      if (savedOrder) printTicket(savedOrder);
      else setError('El pedido se guardó, pero no pude preparar los comprobantes. Puedes reimprimirlos desde el historial.');
    }).then(ok => {
      if (ok) { setPaymentOpen(false); setCart([]); setCustomer(''); setOrderService('Mesa'); setEditingOrderId(null); setSalesTab('history'); }
    });
  }

  if (!data) return <main className="cashier-loading"><ChefHat size={38} /><p>{error || 'Cargando caja…'}</p>{error && <button className="button" onClick={() => void refresh()}>Volver a intentar</button>}</main>;

  const shift = data.shift;
  const noticeOverlay = activeNotice && <div className="cashier-notice-overlay" role="presentation" onClick={() => setActiveNotice(null)}><section className={`cashier-notice-popover priority-${activeNotice.priority.toLowerCase()}`} role="dialog" aria-modal="true" aria-labelledby="cashier-notice-title" onClick={event => event.stopPropagation()}><button className="cashier-notice-close" aria-label="Cerrar aviso" onClick={() => setActiveNotice(null)}><X size={18}/></button><span className="cashier-notice-kicker"><Bell size={15}/> AVISO DEL ADMINISTRADOR · {activeNotice.priority}</span><h2 id="cashier-notice-title">{activeNotice.title}</h2><p>{activeNotice.body}</p><small>Este aviso se cerrará automáticamente en 5 segundos.</small><div className="cashier-notice-progress" /></section></div>;
  function closeNotices() {
    setNoticePanelOpen(false);
    setReadingNotice(null);
  }

  const noticeDialog = (
    <dialog
      ref={noticesDialog}
      id="cashier-notices"
      className="cashier-notice-dialog"
      aria-labelledby="cashier-notices-title"
      onClose={closeNotices}
    >
      <section className="cashier-notice-list">
        <header>
          <h2 id="cashier-notices-title">{readingNotice ? 'Detalle del aviso' : 'Avisos'}</h2>
          <button type="button" aria-label="Cerrar avisos" onClick={closeNotices}><X size={18}/></button>
        </header>
        {readingNotice ? (
          <article className="cashier-notice-detail">
            <button type="button" onClick={() => setReadingNotice(null)}>Volver a los avisos</button>
            <h3>{readingNotice.title}</h3>
            <time>{readingNotice.date}</time>
            <p>{readingNotice.body}</p>
          </article>
        ) : noticeError ? (
          <p className="cashier-notice-empty">{noticeError}</p>
        ) : notices.length ? (
          notices.map(notice => (
            <button type="button" key={notice.id} className="cashier-notice-list-item" onClick={() => {
              setReadingNotice(notice);
              noticesDialog.current?.querySelector('.cashier-notice-list')?.scrollTo(0, 0);
            }}>
              <span className={`badge priority-${notice.priority.toLowerCase()}`}>{notice.priority}</span>
              <strong>{notice.title}</strong>
              <small>{notice.body}</small>
              <time>{notice.date}</time>
            </button>
          ))
        ) : (
          <p className="cashier-notice-empty">No hay avisos publicados para esta sucursal.</p>
        )}
      </section>
    </dialog>
  );

  const header = (
    <header className="cashier-header">
      <a className="cashier-brand" href="/cajero">
        <span className="cashier-brand-logo"><Image src="/images/logo-pollos-roly.png" alt="Pollos Roly" width={64} height={64} priority /></span>
        <strong>Pollos Roly<small>PUNTO DE VENTA</small></strong>
      </a>
      <span className={`cashier-shift-pill ${shift ? 'is-open' : ''}`}><i />{shift ? 'Caja abierta' : 'Caja cerrada'}</span>
      <div className="cashier-header-tools">
        <InstallAppButton variant="cashier"/>
        <button
          type="button"
          className="cashier-theme-button"
          onClick={() => setLightMode(value => {
            const next = !value;
            try { localStorage.setItem('pollos-roly-cashier-theme', next ? 'light' : 'dark'); } catch {}
            return next;
          })}
          aria-label={lightMode ? 'Activar modo oscuro' : 'Activar modo claro'}
          title={lightMode ? 'Modo oscuro' : 'Modo claro'}
        >{lightMode ? <Moon size={18}/> : <Sun size={18}/>}</button>
      </div>
      <div className="cashier-header-user">
        <span className="cashier-avatar">{data.profileName.slice(0, 1).toUpperCase()}</span>
        <span className="cashier-user-name">{data.profileName}<small>Cajero</small></span>
        <span className="cashier-header-branch"><Store size={14}/>{data.branchName}</span>
        <div className="cashier-session-tools">
          <button type="button" className="cashier-bell-button" aria-label="Ver avisos" aria-haspopup="dialog" aria-controls="cashier-notices"
            aria-expanded={noticePanelOpen} onClick={() => setNoticePanelOpen(true)}>
            <Bell className="cashier-bell" size={19}/>{notices.length > 0 && <span>{notices.length}</span>}
          </button>
          <ConfirmSignOutForm><button className="button" aria-label="Cerrar sesión"><LogOut size={18} />Cerrar sesión</button></ConfirmSignOutForm>
        </div>
      </div>
      {noticeDialog}
    </header>
  );

  if (!shift) return <main className={`cashier-page is-opening ${lightMode ? 'cashier-light-mode' : ''}`}>
    {header}
    <BeverageAlerts products={data.products} branches={alertBranches} onTransferred={() => { void refresh(); }} />
    {noticeOverlay}
    <section className="cashier-open-stage">
      <div className="cashier-open-backdrop-art" aria-hidden="true"><Image src="/images/chicken-header.png" alt="" fill sizes="(max-width: 760px) 0px, 520px" priority /></div>
      <form className="cashier-open-card" onSubmit={event => { event.preventDefault(); void submit(() => openCashierShift({ opening: Number(opening), notes: '' }), 'Caja abierta. Ya puedes empezar a registrar ventas.').then(ok => { if (ok) { setPanel('venta'); setOpening(''); } }); }}>
        <span className="cashier-open-icon"><Wallet size={38} /></span>
        <p className="eyebrow">INICIO DE TURNO · {data.branchName}</p>
        <h1>Apertura de Caja</h1>
        <p className="cashier-open-description">Declara el monto inicial de tu caja (sencillo) para empezar a vender.</p>
        {error && <div className="cashier-alert is-error" role="alert">{error}<button type="button" onClick={() => setError('')} aria-label="Cerrar aviso"><X size={16}/></button></div>}
        <label className="cashier-opening-amount">MONTO INICIAL (BS.)<span><b>Bs.</b><input type="number" min="0" max="10000000" step="0.01" required value={opening} onChange={event => setOpening(event.target.value)} placeholder="0.00" disabled={busy} /></span></label>
        <div className="cashier-open-note"><CircleDollarSign size={17}/><span>Este monto se sumará a las ventas en efectivo para el arqueo final.</span></div>
        <button className="button primary cashier-open-submit" disabled={busy}><Wallet size={18}/>{busy ? 'Abriendo caja…' : 'Abrir caja y empezar a vender'}<span aria-hidden="true">›</span></button>
        {message && <p className="cashier-open-success" role="status">{message}</p>}
      </form>
    </section>
    <footer className="cashier-footer">{data.businessName} · Punto de venta · {data.branchName}</footer>
  </main>;

  return <main className={`cashier-page ${panel === 'venta' ? 'cashier-sales-page' : ''} ${lightMode ? 'cashier-light-mode' : ''}`}>
    {header}
    <BeverageAlerts products={data.products} branches={alertBranches} onTransferred={() => { void refresh(); }} />
    {noticeOverlay}
    {(error || message) && <div className={error ? 'cashier-alert is-error' : 'cashier-alert is-success'} role={error ? 'alert' : 'status'}>{error || message}<button onClick={() => { setError(''); setMessage(''); }} aria-label="Cerrar aviso"><X size={16} /></button></div>}
    {panel === 'venta' && <>
      <div className="cashier-sales-heading"><div className="cashier-sales-heading-art" aria-hidden="true" /><div className="cashier-sales-title"><p className="eyebrow">PUNTO DE VENTA <span>›</span> {data.branchName}</p><span className="cashier-sales-title-icon"><ShoppingBag size={24}/></span><div><h1>Ventas</h1><p>Registra pedidos y gestiona tus ventas.</p></div></div><div className="cashier-sales-heading-actions"><button className="button cashier-stock-open-button" onClick={() => setChickenStockOpen(true)}><Drumstick size={16}/>Agregar pollos</button><button className="button cashier-piece-open-button" onClick={() => setIndividualPiecesOpen(true)}><Plus size={16}/>Agregar presa</button><button className="button cashier-piece-remove-button" onClick={() => setRemovePiecesOpen(true)}><Minus size={16}/>Restar presas</button><button className="button cashier-refresh" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/>Actualizar</button><button className="button primary cashier-close-shortcut" onClick={() => setPanel('caja')}><Wallet size={16}/>Cerrar caja</button></div></div>
      <div className="cashier-sales-layout">
        <section className="cashier-catalog"><div className="cashier-catalog-heading"><div><h2><Package size={20}/>Productos</h2><p>Selecciona productos para el pedido actual.</p></div><span className="cashier-count"><Package size={15}/>{products.length}</span></div><div className="cashier-catalog-tools"><label className="cashier-search"><Search size={17}/><input value={productQuery} onChange={event => setProductQuery(event.target.value)} placeholder="Buscar producto..." aria-label="Buscar producto" /></label><div className="cashier-categories">{categories.map(item => { const normalized = item.toLocaleLowerCase('es'); const CategoryIcon = item === 'Todos' ? Grid2X2 : normalized.includes('pollo') ? Drumstick : normalized.includes('snack') ? Popcorn : normalized.includes('bebida') ? CupSoda : ConciergeBell; return <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}><CategoryIcon size={16}/>{item}</button>; })}</div></div><div className="cashier-product-grid" role="region" aria-label="Lista de productos" tabIndex={0}>{products.map(product => { const price = product.onSale && product.salePrice != null ? product.salePrice : product.price; const inOrder = editingOrder?.lines.find(line => line.productId === product.id)?.quantity || 0; const outOfStock = product.tracksStock && (product.stock || 0) + inOrder < 1; const qty = cart.find(line => line.productId === product.id)?.quantity || 0; return <button className="cashier-product" key={product.id} disabled={!shift || outOfStock || busy} onClick={() => add(product.id)}><span className="cashier-product-photo">{product.photoPath ? <img src={productPhotoUrl(product.photoPath)} alt=""/> : <ChefHat size={25}/>}</span><span className="cashier-product-info"><strong>{product.name}</strong><small>{product.category}{product.tracksStock ? ` · ${product.stock} disp.` : ''}</small><b>{money(price)}</b></span>{qty > 0 && <span className="cashier-product-qty">{qty}</span>}<span className="cashier-add"><Plus size={16}/></span></button>; })}{!products.length && <div className="cashier-empty">No hay productos activos que coincidan con la búsqueda.</div>}</div></section>
        <aside className="cashier-sales-side">
          <nav className="cashier-sales-tabs" aria-label="Pedido e historial del turno">
            <button className={salesTab === 'current' ? 'selected' : ''} onClick={() => setSalesTab('current')}><ShoppingBag size={19}/>Pedido actual{cart.length > 0 && <i>{cart.reduce((n, line) => n + line.quantity, 0)}</i>}</button>
            <button className={salesTab === 'history' ? 'selected' : ''} onClick={() => setSalesTab('history')}><History size={19}/>Historial del turno</button>
          </nav>
          {salesTab === 'current' ? <section className="cashier-current-order"><div className="cashier-section-heading"><div><h2>{editingOrder ? `Editar ${editingOrder.ticket}` : 'Nuevo pedido'}</h2><p>{cart.reduce((n, line) => n + line.quantity, 0)} productos</p></div>{editingOrder && <button className="cashier-text-button" onClick={() => { setEditingOrderId(null); setCart([]); setCustomer(''); setOrderService('Mesa'); }} disabled={busy}>Cancelar edición</button>}</div><div className="cashier-cart-lines">{cartProducts.map(item => <article className="cashier-cart-line" key={item.id}><div className="cashier-line-info"><strong>{item.name}</strong><small>{money(isInternalOrder ? 0 : item.onSale && item.salePrice != null ? item.salePrice : item.price)} c/u</small>{item.customizations.map((choice,index)=><button type="button" className="cashier-line-customization" key={index} onClick={() => editCartCustomization(item.id,index)} title="Editar esta configuración" aria-label={`Editar configuración ${index + 1} de ${item.name}`}>{index+1}. {choiceSummary(choice)} <Pencil size={11}/></button>)}</div><div className="cashier-quantity"><button onClick={() => changeQuantity(item.id,-1)} aria-label={`Quitar uno de ${item.name}`}><Minus size={13}/></button><span>{item.quantity}</span><button onClick={() => changeQuantity(item.id,1)} aria-label={`Agregar uno de ${item.name}`}><Plus size={13}/></button></div><strong className="cashier-line-total">{money(isInternalOrder ? 0 : item.quantity * (item.onSale && item.salePrice != null ? item.salePrice : item.price))}</strong></article>)}{!cart.length && <div className="cashier-cart-empty"><ShoppingBag size={27}/><p>El pedido está vacío</p><small>Agrega platos desde el catálogo.</small></div>}</div><div className="cashier-checkout"><div className="cashier-order-service-options" role="group" aria-label="Tipo de pedido">{orderServices.map(service => (
            <button type="button" key={service} className={service === orderService ? 'selected' : ''} aria-pressed={service === orderService}
              disabled={busy || serviceLocked(service)} onClick={() => setOrderService(service)}>{service}</button>
          ))}</div><div className="cashier-total"><span>Total</span><strong>{money(total)}</strong></div><button className="button primary cashier-submit" disabled={!shift || !cart.length || busy} onClick={openPaymentDialog}><CircleDollarSign size={17}/>{isInternalOrder ? (editingOrder ? 'Guardar consumo interno' : 'Registrar consumo interno') : editingOrder ? 'Continuar al pago' : 'Cobrar pedido'}</button></div></section> : <section className="cashier-shift-board"><div className="cashier-shift-summary"><article><small>COMPLETADAS</small><strong>{completedCount}</strong></article><article><small>ANULADAS</small><strong>{cancelledCount}</strong></article><article><small>TOTAL DEL TURNO</small><strong>{money(data.todayTotal)}</strong></article></div><section className="cashier-sold-list"><h3>🍗 Platos vendidos en este turno</h3>{soldProducts.slice(0,12).map(product => <div key={product.name}><strong>{product.name}</strong><span>{product.quantity} unid.</span><b>{money(product.subtotal)}</b></div>)}{!soldProducts.length && <p className="cashier-empty">Todavía no hay productos vendidos en este turno.</p>}</section><div className="cashier-history-tools"><div className="cashier-history-filters">{['Todos','Completadas','Anuladas'].map(filter => <button key={filter} className={historyFilter===filter?'selected':''} onClick={() => setHistoryFilter(filter)}>{filter}</button>)}</div><label><Search size={15}/><input value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} placeholder="Buscar por cliente o ticket…" aria-label="Buscar pedidos del turno"/></label></div><div className="cashier-order-history">{filteredHistory.map(order => <article key={order.id} className={order.status==='Cancelado'?'cancelled':''}><div className="cashier-order-ticket"><strong>#{order.ticket.replace(/^R-0*/, '')}</strong><small>{new Date(order.date).toLocaleTimeString('es-BO',{timeZone:'America/La_Paz',hour:'2-digit',minute:'2-digit'})}</small></div><div className="cashier-order-description"><strong>{order.status==='Cancelado'?'Anulada':order.status==='Entregado'?'Completado':order.status}</strong><small>{order.customer || 'Cliente de mostrador'} · {[order.service, order.service === 'Consumo interno' ? 'Sin cobro' : order.payment].filter(Boolean).join(' · ')}</small></div><b className="cashier-order-amount">{money(order.total)}</b><div className="cashier-order-actions">{order.status!=='Cancelado' && shift && <button title="Editar pedido" aria-label={`Editar ${order.ticket}`} disabled={busy} onClick={() => beginEdit(order)}><Pencil size={15}/></button>}<button title="Reimprimir ticket" aria-label={`Reimprimir ${order.ticket}`} onClick={() => printTicket(order)}><Printer size={15}/></button>{order.status!=='Cancelado' && shift && <button title="Anular pedido" aria-label={`Anular ${order.ticket}`} disabled={busy} onClick={() => { void submit(() => cancelCashierOrder(order.id),'Pedido anulado. Ya no cuenta en las ventas.',() => setHistoryFilter('Anuladas')); }}><Ban size={15}/></button>}</div></article>)}{!filteredHistory.length && <div className="cashier-empty">No hay pedidos que coincidan con este filtro.</div>}</div></section>}
        </aside>
      </div>
    </>}
    {panel === 'caja' && <><div className="cashier-cash-heading"><div><p className="eyebrow">TURNO · {data.branchName}</p><h1>Caja</h1></div><button className="button" onClick={() => setPanel('venta')}><ShoppingBag size={16}/>Volver a ventas</button></div><div className="cashier-cash-grid">{!shift ? <section className="cashier-cash-card"><div className="cashier-cash-icon"><Wallet size={22} /></div><h2>Abrir turno de caja</h2><p>Cuenta el efectivo con el que inicias. Cada cajero administra su propio turno.</p><form onSubmit={event => { event.preventDefault(); void submit(() => openCashierShift({ opening: Number(opening), notes: '' }), 'Turno de caja abierto.'); }}><label>Fondo inicial (Bs)<input type="number" min="0" step="0.01" required value={opening} onChange={e => setOpening(e.target.value)} placeholder="0.00" /></label><button className="button primary" disabled={busy}><Check size={16} />Abrir caja</button></form></section> : <>
      <section className="cashier-cash-card"><div className="cashier-cash-card-heading"><div><div className="cashier-cash-icon"><Wallet size={22} /></div><h2>Turno abierto</h2><p>{data.branchName} · {new Date(shift.openedAt).toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}</p></div><span className="cashier-shift-pill is-open"><i />Activo</span></div><div className="cashier-cash-numbers"><div><small>Fondo inicial</small><strong>{money(shift.opening)}</strong></div><div><small>Efectivo esperado</small><strong>{money(data.expectedCash)}</strong></div></div></section>
      <section className="cashier-cash-card cashier-close-card"><div className="cashier-cash-icon"><Check size={22} /></div><h2>Cerrar turno</h2><p>El efectivo esperado se calcula automáticamente con el fondo inicial y las ventas en efectivo. Cuenta el dinero disponible e ingresa el monto exacto.</p><form onSubmit={event => { event.preventDefault(); void submit(() => closeCashierShift({ shiftId: shift.id, counted: Number(counted), notes: '' }), 'Turno cerrado y arqueo guardado.'); }}><label>Efectivo contado (Bs)<input type="number" min="0" step="0.01" required value={counted} onChange={e => setCounted(e.target.value)} placeholder={data.expectedCash.toFixed(2)} /></label><div className="cashier-expected"><span>Diferencia estimada</span><strong>{money(Number(counted || 0) - data.expectedCash)}</strong></div><button className="button primary" disabled={busy}><Check size={16} />Cerrar y guardar arqueo</button></form></section>
    </>}</div></>}
    {removePiecesOpen && <div className="cashier-payment-overlay" onMouseDown={() => setRemovePiecesOpen(false)}><section className="cashier-payment-dialog chicken-stock-dialog individual-piece-dialog" role="dialog" aria-modal="true" aria-labelledby="cashier-remove-piece-title" onMouseDown={event => event.stopPropagation()}><header><div><small>INVENTARIO DE PRESAS · {data.branchName}</small><h2 id="cashier-remove-piece-title">Restar presas</h2></div><button type="button" onClick={() => setRemovePiecesOpen(false)} aria-label="Cerrar"><X size={19}/></button></header><p className="cashier-stock-description">Indica cuántas presas retirar de la caja. No puedes restar más de la cantidad disponible.</p><div className="individual-preparation-options" role="group" aria-label="Preparación"><button type="button" className={removePreparation === 'Broaster' ? 'selected' : ''} aria-pressed={removePreparation === 'Broaster'} onClick={() => setRemovePreparation('Broaster')}><Drumstick size={17}/>Broaster</button><button type="button" className={removePreparation === 'Brasa' ? 'selected' : ''} aria-pressed={removePreparation === 'Brasa'} onClick={() => setRemovePreparation('Brasa')}><Flame size={17}/>Brasa</button></div><div className="individual-piece-inputs">{pieceNames.map(piece=><label className="cashier-stock-quantity" key={piece}>{piece} <small className="individual-piece-available">Disponible: {data.pieceStock[removePreparation][piece]}</small><input type="number" min="0" max={data.pieceStock[removePreparation][piece]} step="1" value={removePieceCounts[piece]} onChange={event => setRemovePieceCounts(current => ({ ...current, [piece]: event.target.value }))}/></label>)}</div><footer><button type="button" className="cashier-payment-cancel" onClick={()=>setRemovePiecesOpen(false)}>Cancelar</button><button type="button" className="cashier-payment-confirm" disabled={busy||pieceNames.some(piece=>!validPieceQuantity(removePieceCounts[piece])||pieceQuantity(removePieceCounts[piece])>data.pieceStock[removePreparation][piece])||pieceNames.reduce((total,piece)=>total+pieceQuantity(removePieceCounts[piece]),0)<1||pieceNames.reduce((total,piece)=>total+pieceQuantity(removePieceCounts[piece]),0)>10000} onClick={()=>void submit(async()=>{const result=await removeIndividualPiecesFromStock(removePreparation,{Ala:pieceQuantity(removePieceCounts.Ala),Pechuga:pieceQuantity(removePieceCounts.Pechuga),Contra:pieceQuantity(removePieceCounts.Contra),Pierna:pieceQuantity(removePieceCounts.Pierna)});return result.error?{ok:false,error:result.error}:{ok:true};},"Presas restadas del stock.",()=>{setRemovePiecesOpen(false);setRemovePieceCounts({Ala:'0',Pechuga:'0',Contra:'0',Pierna:'0'});void refresh();})}>Restar del stock <Minus size={17}/></button></footer></section></div>}
    {individualPiecesOpen && <div className="cashier-payment-overlay" onMouseDown={() => setIndividualPiecesOpen(false)}><section className="cashier-payment-dialog chicken-stock-dialog individual-piece-dialog" role="dialog" aria-modal="true" aria-labelledby="cashier-piece-title" onMouseDown={event => event.stopPropagation()}><header><div><small>INVENTARIO DE PRESAS · {data.branchName}</small><h2 id="cashier-piece-title">Agregar presa</h2></div><button type="button" onClick={() => setIndividualPiecesOpen(false)} aria-label="Cerrar"><X size={19}/></button></header><p className="cashier-stock-description">Agrega presas sueltas a la caja y elige si son Broaster o Brasa.</p><div className="individual-preparation-options" role="group" aria-label="Preparación"><button type="button" className={individualPreparation === 'Broaster' ? 'selected' : ''} aria-pressed={individualPreparation === 'Broaster'} onClick={() => setIndividualPreparation('Broaster')}><Drumstick size={17}/>Broaster</button><button type="button" className={individualPreparation === 'Brasa' ? 'selected' : ''} aria-pressed={individualPreparation === 'Brasa'} onClick={() => setIndividualPreparation('Brasa')}><Flame size={17}/>Brasa</button></div><div className="individual-piece-inputs">{pieceNames.map(piece=><label className="cashier-stock-quantity" key={piece}>{piece}<input type="number" min="0" max="10000" step="1" value={individualPieceCounts[piece]} onChange={event => setIndividualPieceCounts(current => ({ ...current, [piece]: event.target.value }))}/></label>)}</div><footer><button type="button" className="cashier-payment-cancel" onClick={()=>setIndividualPiecesOpen(false)}>Cancelar</button><button type="button" className="cashier-payment-confirm" disabled={busy||pieceNames.some(piece=>!validPieceQuantity(individualPieceCounts[piece]))||pieceNames.reduce((total,piece)=>total+pieceQuantity(individualPieceCounts[piece]),0)<1||pieceNames.reduce((total,piece)=>total+pieceQuantity(individualPieceCounts[piece]),0)>10000} onClick={()=>void submit(async()=>{const result=await addIndividualPiecesToStock(individualPreparation,{Ala:pieceQuantity(individualPieceCounts.Ala),Pechuga:pieceQuantity(individualPieceCounts.Pechuga),Contra:pieceQuantity(individualPieceCounts.Contra),Pierna:pieceQuantity(individualPieceCounts.Pierna)});return result.error?{ok:false,error:result.error}:{ok:true};},"Presas agregadas al stock.",()=>{setIndividualPiecesOpen(false);setIndividualPieceCounts({Ala:'0',Pechuga:'0',Contra:'0',Pierna:'0'});void refresh();})}>Agregar al stock <Plus size={17}/></button></footer></section></div>}
    {chickenStockOpen && <div className="cashier-payment-overlay" onMouseDown={() => setChickenStockOpen(false)}><section className="cashier-payment-dialog chicken-stock-dialog" role="dialog" aria-modal="true" aria-labelledby="cashier-stock-title" onMouseDown={event => event.stopPropagation()}><header><div><small>INVENTARIO DE POLLOS · {data.branchName}</small><h2 id="cashier-stock-title">Agregar pollos</h2></div><button type="button" onClick={() => setChickenStockOpen(false)} aria-label="Cerrar"><X size={19}/></button></header><p className="cashier-stock-description">Puedes ingresar medios pollos. Cada pollo agrega 2 de cada presa; 0,5 agrega 1 ala, 1 pechuga, 1 contra y 1 pierna a la preparación seleccionada.</p><div className="cashier-stock-piece-grid">{([{label:"Broaster",key:"Broaster"},{label:"Brasa",key:"Brasa"}] as const).map(prep=><div className="cashier-stock-prep-card" key={prep.key}><strong>{prep.label}</strong><div>{(["Ala","Pechuga","Contra","Pierna"] as const).map(piece=><p key={piece}><span>{piece}</span><b>{data.pieceStock[prep.key][piece]}</b></p>)}</div></div>)}</div><label className="cashier-stock-quantity">Pollos Broaster<input type="number" min="0" max="10000" step="0.5" value={broasterCount} onChange={e=>setBroasterCount(e.target.value)}/></label><label className="cashier-stock-quantity">Pollos Brasa<input type="number" min="0" max="10000" step="0.5" value={espiedoCount} onChange={e=>setEspiedoCount(e.target.value)}/></label><footer><button type="button" className="cashier-payment-cancel" onClick={()=>setChickenStockOpen(false)}>Cancelar</button><button type="button" className="cashier-payment-confirm" disabled={busy||!validChickenQuantity(broasterCount)||!validChickenQuantity(espiedoCount)||chickenQuantity(broasterCount)+chickenQuantity(espiedoCount)<0.5||chickenQuantity(broasterCount)+chickenQuantity(espiedoCount)>10000} onClick={()=>void submit(async()=>{const result=await addWholeChickensToStock(chickenQuantity(broasterCount),chickenQuantity(espiedoCount));return result.error?{ok:false,error:result.error}:{ok:true};},"Pollos agregados al stock.",()=>{setChickenStockOpen(false);void refresh();})}>Agregar al stock <Plus size={17}/></button></footer></section></div>}
    {customizingProduct && panel === 'venta' && (
      <div className="cashier-chicken-overlay" onMouseDown={() => setCustomizingProductId(null)}>
        <section className="cashier-chicken-dialog" role="dialog" aria-modal="true" aria-labelledby="cashier-chicken-title" onMouseDown={event => event.stopPropagation()}>
          <header>
            <div>
              <h2 id="cashier-chicken-title">{editingCustomizationIndex !== null ? 'Editar configuración' : 'Personalizar pedido'}</h2>
              <p>{customizingProduct.name} · {money(customizingProduct.onSale && customizingProduct.salePrice != null ? customizingProduct.salePrice : customizingProduct.price)}</p>
            </div>
            <button type="button" aria-label="Cerrar personalización" onClick={() => setCustomizingProductId(null)}><X size={18}/></button>
          </header>
          <section className="cashier-choice-group">
            <div className="cashier-choice-heading">
              <Drumstick size={18}/>
              <div>
                <strong>Elige las presas</strong>
                <small>{perPiece > 1 ? `Selecciona ${maxCuts} presas; puedes repetir la misma.` : minCuts === 2 ? 'Selecciona dos presas para el cuarto.' : 'Selecciona una presa.'}</small>
              </div>
              <b aria-live="polite">{selectedCuts.length}/{maxCuts}</b>
            </div>
            {maxCuts > 2 && (
              <div className="cashier-whole-preparations" role="group" aria-label="Preparación de todas las presas">
                {chickenPreparations.map(preparation => (
                  <button
                    type="button"
                    key={preparation}
                    aria-pressed={selectedCuts.length === maxCuts && selectedCuts.every(cut => cut.preparation === preparation)}
                    onClick={() => chooseAllCuts(preparation)}
                  >
                    Todo {preparation}
                  </button>
                ))}
              </div>
            )}
            <div className="cashier-cut-options">
              {availableCuts.flatMap(piece => chickenPreparations.map(preparation => {
                const selected = selectedCuts.find(cut => cut.piece === piece);
                const pressed = selected?.preparation === preparation;
                const Icon = preparation === 'Brasa' ? Flame : Drumstick;
                if (perPiece > 1) {
                  const chosenForPiece = selectedCuts.filter(cut => cut.piece === piece);
                  const count = chosenForPiece.filter(cut => cut.preparation === preparation).length;
                  const cut = { piece, preparation };
                  return (
                    <div className={`cashier-cut-stepper ${count > 0 ? 'selected' : ''}`} key={piece + preparation}>
                      <button type="button" className="cashier-cut-name" disabled={chosenForPiece.length >= perPiece || selectedCuts.length >= maxCuts}
                        onClick={() => changeCutQuantity(cut, 1)} aria-label={`Agregar ${piece} ${preparation}`}>
                        <Icon size={16}/><span>{piece} {preparation}</span><Plus className="cashier-cut-increment" size={13}/>
                      </button>
                      <div className="cashier-cut-count">
                        <button type="button" disabled={count === 0} onClick={() => changeCutQuantity(cut, -1)}
                          aria-label={`Quitar ${piece} ${preparation}`}><Minus size={13}/></button>
                        <span aria-label={`${count} de ${piece} ${preparation}`}>{count}</span>
                      </div>
                    </div>
                  );
                }
                return (
                  <button type="button" key={piece + preparation} className={pressed ? 'selected' : ''} aria-pressed={pressed}
                    disabled={!selected && selectedCuts.length >= maxCuts} onClick={() => toggleCut({ piece, preparation })}>
                    <Icon size={16}/><span>{piece} {preparation}</span>
                  </button>
                );
              }))}
            </div>
          </section>
          <section className="cashier-choice-group">
            <div className="cashier-choice-heading">
              <span aria-hidden="true">🍚</span>
              <div><strong>Acompañamientos</strong><small>¿Con qué viene servido?</small></div>
              <button type="button" className="cashier-complete-choice" aria-pressed={selectedAccompaniments.length === 3}
                onClick={() => setSelectedAccompaniments(selectedAccompaniments.length === 3 ? [] : ['Arroz', 'Fideo', 'Papa'])}>Completo</button>
            </div>
            <div className="cashier-cut-options">
              {(['Arroz', 'Fideo', 'Papa'] as const).map(side => (
                <button type="button" key={side} className={selectedAccompaniments.includes(side) ? 'selected' : ''}
                  aria-pressed={selectedAccompaniments.includes(side)}
                  onClick={() => setSelectedAccompaniments(current => current.includes(side) ? current.filter(item => item !== side) : [...current, side])}>
                  <span aria-hidden="true">{side === 'Arroz' ? '🍚' : side === 'Fideo' ? '🍝' : '🥔'}</span>{side}
                </button>
              ))}
            </div>
          </section>
          <footer className="cashier-order-service-footer">
            <button type="button" className="cashier-payment-cancel" onClick={() => setCustomizingProductId(null)}>Cancelar</button>
            {editingCustomizationIndex !== null
              ? <button type="button" className="cashier-payment-confirm" disabled={!canAddChicken} onClick={() => addChickenChoice(orderService)}>Guardar cambios</button>
              : <div className="cashier-order-service-options" role="group" aria-label="Agregar al pedido según el tipo de servicio">
                {orderServices.map(service => (
                  <button type="button" key={service} className="cashier-payment-confirm"
                    disabled={!canAddChicken || serviceLocked(service)}
                    onClick={() => addChickenChoice(service)}>{service}</button>
                ))}
              </div>}
          </footer>
        </section>
      </div>
    )}
    {paymentOpen && panel === 'venta' && <div className="cashier-payment-overlay" onMouseDown={() => !busy && setPaymentOpen(false)}><section className={method === 'Mixto' ? 'cashier-payment-dialog cashier-payment-redesign' : 'cashier-payment-dialog cashier-payment-redesign is-single-payment'} role="dialog" aria-modal="true" aria-labelledby="cashier-payment-title" onMouseDown={event => event.stopPropagation()}><header><div><small>COBRAR PEDIDO</small><h2 id="cashier-payment-title">Cobrar pedido</h2></div><button type="button" aria-label="Cerrar cobro" onClick={() => !busy && setPaymentOpen(false)}><X size={19}/></button></header><div className="cashier-payment-layout"><aside className="cashier-payment-left"><label className="cashier-payment-customer">Nombre del cliente (opcional)<input value={customer} onChange={event => setCustomer(event.target.value)} placeholder="Ej. Juan Pérez" maxLength={60} autoComplete="given-name" /></label><div className="cashier-payment-mix-status"><strong>{method === 'Mixto' ? '✓ Pago mixto activo' : `Pago por ${method}`}</strong><small>{method === 'Mixto' ? 'Combina efectivo y QR para este pedido.' : 'Elige el método que usará el cliente.'}</small></div><div className="cashier-payment-methods">{([{id:'Efectivo',label:'Efectivo',icon:CircleDollarSign},{id:'QR',label:'QR / Billetera',icon:QrCode},{id:'Mixto',label:'Pago mixto',icon:ArrowDownUp}] as const).map(({id,label,icon:Icon}) => <button type="button" key={id} className={method===id?'selected':''} onClick={() => setPaymentMode(id)}><Icon size={17}/>{label}</button>)}</div>{method === 'Mixto' && <div className="cashier-payment-method-order"><span>1.er método</span><button type="button" className={activePaymentField === 'Efectivo' ? 'active' : ''} onClick={() => setActivePaymentField('Efectivo')}><CircleDollarSign size={15}/> Efectivo</button><span>2.º método</span><button type="button" className={activePaymentField === 'QR' ? 'active' : ''} onClick={() => setActivePaymentField('QR')}><QrCode size={15}/> QR / Billetera</button></div>}</aside><div className="cashier-payment-right"><div className="cashier-payment-due"><span>Total a cobrar</span><strong>{money(total)}</strong></div>{method === 'Mixto' ? <><div className="cashier-payment-split-summary"><div><span>Efectivo</span><strong>{money(amountValue(mixedPayment.Efectivo))}</strong></div><div><span>QR / Billetera</span><strong>{money(amountValue(mixedPayment.QR))}</strong></div></div><div className="cashier-payment-split-fields">{(['Efectivo','QR'] as const).map(key => <label key={key} className={activePaymentField===key?'active':''} onClick={() => setActivePaymentField(key)}>{key === 'QR' ? 'QR / Billetera' : key}<input type="number" min="0" step="0.01" inputMode="decimal" value={mixedPayment[key]} onFocus={() => setActivePaymentField(key)} onChange={event => setMixedPayment(current => ({...current,[key]:event.target.value}))} aria-label={`Monto por ${key}`} /></label>)}</div><label className="cashier-payment-given cashier-payment-mixed-cash">Efectivo que entrega el cliente<span>Bs.</span><input type="number" min="0" step="0.01" inputMode="decimal" value={cashGiven} onFocus={() => setActivePaymentField('cashGiven')} onChange={event => setCashGiven(event.target.value)} placeholder="0.00"/></label><div className={`cashier-payment-validity ${paymentMatchesTotal?'valid':''}`}>{paymentMatchesTotal ? '✓ Montos correctos' : `Falta ${money(Math.max(0,total-splitTotal))} para completar el pago`}</div></> : <><div className="cashier-payment-split-summary"><div><span>{method === 'QR' ? 'QR / Billetera' : 'Efectivo'}</span><strong>{money(method === 'QR' ? amountValue(digitalReceived) : amountValue(cashGiven))}</strong></div></div><label className={`cashier-payment-single-amount ${activePaymentField === (method === 'QR' ? 'digitalReceived' : 'cashGiven') ? 'active' : ''}`}>{method === 'QR' ? 'QR / Billetera' : 'Efectivo'}<input type="number" min="0" step="0.01" inputMode="decimal" value={method === 'QR' ? digitalReceived : cashGiven} onFocus={() => setActivePaymentField(method === 'QR' ? 'digitalReceived' : 'cashGiven')} onChange={event => method === 'QR' ? setDigitalReceived(event.target.value) : setCashGiven(event.target.value)} aria-label={`Monto recibido por ${method}`} /></label><div className={`cashier-payment-validity ${paymentMatchesTotal?'valid':''}`}>{paymentMatchesTotal ? '✓ Monto correcto' : `Falta ${money(Math.max(0,total-(method === 'QR' ? amountValue(digitalReceived) : amountValue(cashGiven))))} para completar el pago`}</div></>}<div className="cashier-payment-pad"><div className="cashier-number-pad">{['1','2','3','4','5','6','7','8','9','C','0','⌫','.'].map(key => <button type="button" key={key} className={key === 'C' ? 'clear' : ''} onClick={() => key === 'C' ? writePaymentField('') : pressPaymentKey(key === 'C' ? '' : key)}>{key}</button>)}</div><div className="cashier-payment-pad-actions">{method === 'Mixto' && <button type="button" onClick={autoDividePayment}>Auto-dividir ({money(total / 2)} c/u)</button>}<button type="button" onClick={fillExactPayment}>{method === 'Mixto' ? 'Completar monto restante' : 'Pago exacto'}</button></div></div>{(method==='Efectivo'||method==='Mixto') && <div className="cashier-payment-change"><span>Efectivo recibido</span><strong>{money(amountValue(cashGiven))}</strong><span>Cambio</span><strong>{money(changeAmount)}</strong></div>}</div></div><footer><button type="button" className="cashier-payment-cancel" onClick={() => setPaymentOpen(false)} disabled={busy}>Cancelar</button><button type="button" className="cashier-payment-confirm" onClick={confirmPayment} disabled={busy||!paymentMatchesTotal}>{busy?'Guardando…':'Emitir ticket'}<Check size={17}/></button></footer></section></div>}
    {printPreview && <div className="cashier-print-preview" role="dialog" aria-modal="true" aria-labelledby="cashier-print-title"><section className="cashier-print-dialog"><header><div><small>VISTA PREVIA</small><h2 id="cashier-print-title">{printPreview.title}</h2></div><button type="button" onClick={closePrintPreview} aria-label="Cerrar vista previa"><X size={19}/></button></header><div className="cashier-print-sheet"><style dangerouslySetInnerHTML={{ __html: printPreview.style }} /><div dangerouslySetInnerHTML={{ __html: printPreview.body }} /></div><footer><button type="button" className="cashier-payment-cancel" onClick={closePrintPreview}>Cerrar</button><button type="button" className="cashier-payment-confirm" onClick={printReceiptPages}><Printer size={17}/>Imprimir 2 tickets</button></footer></section></div>}
    <footer className="cashier-footer">{data.businessName} · Punto de venta · {data.branchName}</footer>
  </main>;
}

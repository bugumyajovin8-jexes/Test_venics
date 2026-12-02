import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Expense } from '../db';
import { useStore } from '../store';
import { formatCurrency } from '../utils/format';
import { Wallet, ChevronDown, Pencil, Trash2, Home, Zap, Droplets, Truck, Users, Utensils, Wrench, Tag, Check, type LucideIcon } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { SyncService } from '../services/sync';
import { TelemetryService } from '../services/telemetry';
import { addMonths, differenceInCalendarDays, format, startOfDay, startOfMonth, subMonths, addDays } from 'date-fns';
import { nowIso } from '../services/clock';
import { fullName } from '../utils/names';

import { t, tData, monthNames } from '../i18n';

/*
 * Matumizi, rebuilt from the Desktop mockup of 2026-12-01: the month at a
 * glance (its total against the month before, the year so far, six months of
 * bars), its expenses as a table with who recorded each, the form always open
 * on the right, and where the money went.
 *
 * Kept from before: staff need "Ruhusu Matumizi" to come in at all, every new
 * expense runs the boss's three checks (round and vague, late at night, a
 * spike) and goes in the activity log, and only the boss deletes. New: the
 * person who recorded it is saved with it (user_id, as the Mobile app has done
 * since 2026-11-30), and the boss can correct one.
 */

// The same list and colours as the Mobile app (utils/expenseCategories.ts there).
const CATEGORIES = ['Kodi', 'Umeme', 'Maji', 'Usafiri', 'Mishahara', 'Chakula', 'Matengenezo', 'Mengineyo'];
const LOOK: Record<string, { icon: LucideIcon; pill: string; bar: string }> = {
  Kodi: { icon: Home, pill: 'bg-orange-100 text-orange-800', bar: 'bg-orange-500' },
  Umeme: { icon: Zap, pill: 'bg-yellow-100 text-yellow-800', bar: 'bg-yellow-500' },
  Maji: { icon: Droplets, pill: 'bg-sky-100 text-sky-800', bar: 'bg-sky-500' },
  Usafiri: { icon: Truck, pill: 'bg-indigo-100 text-indigo-800', bar: 'bg-indigo-500' },
  Mishahara: { icon: Users, pill: 'bg-green-100 text-green-800', bar: 'bg-green-600' },
  Chakula: { icon: Utensils, pill: 'bg-rose-100 text-rose-800', bar: 'bg-rose-500' },
  Matengenezo: { icon: Wrench, pill: 'bg-gray-100 text-gray-700', bar: 'bg-gray-500' },
  Mengineyo: { icon: Tag, pill: 'bg-purple-100 text-purple-800', bar: 'bg-purple-500' },
};
const look = (c: string) => LOOK[c] ?? { icon: Tag, pill: 'bg-gray-100 text-gray-700', bar: 'bg-gray-400' };
const NO_NOTE = 'Maelezo hayakuwekwa';

const monthKeyOf = (d: Date) => format(d, 'yyyy-MM');
const monthStartOf = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

export default function Matumizi() {
  const { user, showConfirm, showToast, isBoss, isFeatureEnabled } = useStore();
  const boss = isBoss();
  const settings = useLiveQuery(() => db.settings.get(1));
  const currency = settings?.currency || 'TZS';
  const money = (n: number) => formatCurrency(n, currency);
  const shopId = user?.shopId;

  const expensesRaw = useLiveQuery(async () => {
    if (!shopId) return [];
    const list = await db.expenses.filter(e => e.isDeleted !== 1 && e.shop_id === shopId).toArray();
    return list.sort((a, b) => {
      const byDate = new Date(b.date).getTime() - new Date(a.date).getTime();
      return byDate !== 0 ? byDate : (b.created_at || '').localeCompare(a.created_at || '');
    });
  }, [shopId]);
  const expenses = expensesRaw ?? [];
  const people = useLiveQuery(async () => {
    if (!shopId) return new Map<string, string>();
    const users = await db.users.where('shop_id').equals(shopId).toArray();
    return new Map(users.map(u => [u.id, fullName(u.name)]));
  }, [shopId]);

  // ---- Which month: the current one, unless another is picked (the owner,
  // 2026-12-02: it is where today's expenses go, even on the 1st) ----
  const today = startOfDay(new Date());
  const thisMonth = monthKeyOf(today);
  const [chosen, setChosen] = useState<string | null>(null);
  const firstDay = useMemo(() => {
    let first: string | null = null;
    for (const e of expenses) { const k = dayKey(new Date(e.date)); if (!first || k < first) first = k; }
    return first;
  }, [expenses]);
  const months = useMemo(() => {
    const out: string[] = [];
    const floor = firstDay ? startOfMonth(new Date(`${firstDay}T00:00:00`)) : startOfMonth(today);
    for (let m = startOfMonth(today); m >= floor; m = subMonths(m, 1)) out.push(monthKeyOf(m));
    return out;
  }, [firstDay, thisMonth]);
  const selected = chosen ?? thisMonth;
  const start = monthStartOf(selected);
  const end = addMonths(start, 1);
  const live = selected === thisMonth;

  const inRange = (e: Expense, a: Date, b: Date) => { const at = new Date(e.date).getTime(); return at >= a.getTime() && at < b.getTime(); };
  const sumOf = (list: Expense[]) => list.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const monthList = expenses.filter(e => inRange(e, start, end));
  const total = sumOf(monthList);

  // Against the month before, if it was recorded in full; a running month on its whole days.
  const prevStart = subMonths(start, 1);
  const comparable = !!firstDay && firstDay <= dayKey(prevStart);
  const compare = useMemo(() => {
    if (!comparable) return null;
    if (live) {
      const n = differenceInCalendarDays(today, start);
      if (n <= 0) return null;
      const prevEnd = addDays(prevStart, n) < start ? addDays(prevStart, n) : start;
      return { cur: sumOf(expenses.filter(e => inRange(e, start, addDays(start, n)))), prev: sumOf(expenses.filter(e => inRange(e, prevStart, prevEnd))), live: true };
    }
    return { cur: total, prev: sumOf(expenses.filter(e => inRange(e, prevStart, start))), live: false };
  }, [comparable, live, selected, expenses]);
  const prevName = monthNames()[prevStart.getMonth()];
  const chip = (() => {
    if (!compare) return null;
    const p = pct(compare.cur, compare.prev);
    if (p === null) return null;
    const text = p === 0
      ? (compare.live ? t('sawa na siku hizo za {m}', { m: prevName }) : t('sawa na {m}', { m: prevName }))
      : compare.live
        ? (p > 0 ? t('▲ juu {p}% ya siku hizo za {m}', { p, m: prevName }) : t('▼ chini {p}% ya siku hizo za {m}', { p: -p, m: prevName }))
        : (p > 0 ? t('▲ juu {p}% ya {m}', { p, m: prevName }) : t('▼ chini {p}% ya {m}', { p: -p, m: prevName }));
    // More spent is the warning colour; less is good.
    return { text, tone: p > 0 ? 'bg-orange-100 text-orange-800' : p < 0 ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700' };
  })();
  const yearTotal = sumOf(expenses.filter(e => new Date(e.date).getFullYear() === start.getFullYear()));
  const six = Array.from({ length: 6 }, (_, i) => {
    const m = subMonths(start, 5 - i);
    return { key: monthKeyOf(m), label: monthNames()[m.getMonth()].slice(0, 3), value: sumOf(expenses.filter(e => inRange(e, m, addMonths(m, 1)))) };
  });
  const sixMax = Math.max(1, ...six.map(s => s.value));

  // ---- The table, by category if one is chosen ----
  const [category, setCategory] = useState<string | null>(null);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of monthList) m.set(e.category, (m.get(e.category) ?? 0) + (Number(e.amount) || 0));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthList]);
  const shown = category ? monthList.filter(e => e.category === category) : monthList;
  useEffect(() => { setCategory(null); }, [selected]);

  // ---- Where the money went, against the month before ----
  const prevByCat = useMemo(() => {
    const m = new Map<string, number>();
    if (!comparable || live) return m;
    for (const e of expenses) if (inRange(e, prevStart, start)) m.set(e.category, (m.get(e.category) ?? 0) + (Number(e.amount) || 0));
    return m;
  }, [comparable, live, selected, expenses]);
  const riser = byCat
    .map(([c, v]) => ({ c, v, prev: prevByCat.get(c) ?? 0 }))
    .filter(x => x.prev > 0 && x.v > x.prev)
    .sort((a, b) => (b.v - b.prev) - (a.v - a.prev))[0];

  // ---- The form ----
  const [editing, setEditing] = useState<Expense | null>(null);
  const [amount, setAmount] = useState('');
  const [formCategory, setFormCategory] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => dayKey(new Date()));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [picker, setPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // N: straight to the amount, unless typing somewhere already.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); amountRef.current?.focus(); }
      if (e.key === 'Escape') setPicker(false);
    };
    const onClick = (e: MouseEvent) => { if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPicker(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick); };
  }, []);

  if (!boss && !isFeatureEnabled('staff_expense_management')) {
    return (
      <div className="p-8 text-center flex flex-col items-center justify-center min-h-[50vh]">
        <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mb-4">
          <Wallet className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-gray-800 mb-2">{t('Hauna Ruhusa')}</h2>
        <p className="text-gray-500">{t('Meneja wako hajakupa ruhusa ya kuona au kuongeza matumizi.')}</p>
      </div>
    );
  }

  const formatAmount = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    return clean ? Number(clean).toLocaleString('en-US') : '';
  };
  const resetForm = () => { setEditing(null); setAmount(''); setFormCategory(null); setNote(''); setDate(dayKey(new Date())); setFormError(null); };

  // A day other than today is kept at its midday, so no time zone moves it.
  const dateToSave = (d: string) => (d === dayKey(new Date()) ? nowIso() : new Date(`${d}T12:00:00`).toISOString());

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawAmount = Number(amount.replace(/,/g, '')) || 0;
    if (rawAmount <= 0) { setFormError(t('Weka kiasi cha matumizi.')); amountRef.current?.focus(); return; }
    if (!formCategory) { setFormError(t('Chagua kundi la matumizi.')); return; }
    if (!date || date > dayKey(new Date())) { setFormError(t('Chagua tarehe ya leo au iliyopita.')); return; }
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await db.expenses.update(editing.id, {
          amount: rawAmount,
          category: formCategory,
          description: note.trim() || NO_NOTE,
          date: dayKey(new Date(editing.date)) === date ? editing.date : dateToSave(date),
          updated_at: nowIso(),
          synced: 0,
        });
        showToast(t('Matumizi yamebadilishwa'), 'success');
      } else {
        const expense: Expense = {
          id: uuidv4(),
          shop_id: shopId || '',
          user_id: user?.id,
          amount: rawAmount,
          category: formCategory,
          description: note.trim() || NO_NOTE,
          date: dateToSave(date),
          created_at: nowIso(),
          updated_at: nowIso(),
          isDeleted: 0,
          synced: 0,
        };
        await db.expenses.add(expense);
        TelemetryService.trackExpense(expense.category, expense.amount);

        // The boss's checks on every new expense (as before the redesign).
        const isRoundLarge = rawAmount >= 10000 && rawAmount % 5000 === 0;
        const descWords = expense.description.trim().split(/\s+/).length;
        const descLower = expense.description.toLowerCase();
        const isVague = expense.description === NO_NOTE || descWords <= 2 || descLower === 'matumizi' || descLower === 'matumizi mengine';
        if (isRoundLarge && isVague) {
          await SyncService.logAction('anomaly_expense_vague_round', {
            expense_id: expense.id, amount: rawAmount, employee_name: user?.name || 'Mhudumu', description: expense.description,
            warning: `Gharama ya nambari kamili thubutu yenye maelezo mafupi mno yasiyojitosheleza duka. (Imeandikwa: "${expense.description}")`,
          });
        }
        const currentHour = new Date().getHours();
        if ((currentHour >= 19 || currentHour <= 2) && !isVague) {
          await SyncService.logAction('anomaly_expense_late', {
            expense_id: expense.id, amount: rawAmount, employee_name: user?.name || 'Mhudumu', description: expense.description,
            warning: `Matumizi yamesajiliwa kwa ghafla karibu au baada ya masaa ya kufunga duka (saa ${currentHour}:00).`,
          });
        }
        const since = Date.now() - 30 * 86400000;
        const averageDaily = sumOf(expenses.filter(x => new Date(x.date).getTime() >= since)) / 30;
        const todayTotal = sumOf(expenses.filter(x => new Date(x.date).toDateString() === new Date().toDateString())) + rawAmount;
        if (todayTotal > averageDaily * 3 && rawAmount >= 20000 && averageDaily > 0) {
          await SyncService.logAction('anomaly_expense_spike', {
            expense_id: expense.id, amount: rawAmount, employee_name: user?.name || 'Mhudumu', today_total: todayTotal, average_daily: Math.round(averageDaily),
            warning: `Jumla ya matumizi ya leo (${formatCurrency(todayTotal, currency)}) ni makubwa sana ukilinganisha na wastani wa siku 30 zilizopita.`,
          });
        }
        await SyncService.logAction('add_expense', { category: expense.category, amount: rawAmount, description: expense.description });
        showToast(t('Matumizi yamehifadhiwa'), 'success');
      }
      // Show the month it went into.
      setChosen(monthKeyOf(new Date(`${date}T12:00:00`)));
      resetForm();
      SyncService.sync().catch(err => console.error('Sync failed:', err));
    } catch (err) {
      console.error('Failed to save expense:', err);
      setFormError(t('Imeshindwa kuhifadhi matumizi. Tafadhali jaribu tena.'));
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (e: Expense) => {
    setEditing(e);
    setAmount(Number(e.amount).toLocaleString('en-US'));
    setFormCategory(e.category);
    setNote(e.description && e.description !== NO_NOTE ? e.description : '');
    setDate(dayKey(new Date(e.date)));
    setFormError(null);
    amountRef.current?.focus();
  };

  const handleDelete = (e: Expense) => {
    showConfirm(t('Futa Matumizi'), t('Una uhakika unataka kufuta matumizi haya?'), async () => {
      await db.expenses.update(e.id, { isDeleted: 1, updated_at: nowIso(), synced: 0 });
      if (editing?.id === e.id) resetForm();
      SyncService.sync();
    });
  };

  const monthLabel = (key: string) => { const d = monthStartOf(key); return `${monthNames()[d.getMonth()]} ${d.getFullYear()}`; };
  const shortDate = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${monthNames()[d.getMonth()].slice(0, 3)}`; };
  const loading = expensesRaw === undefined;

  return (
    <div className="min-h-full pb-8" data-testid="matumizi">
      <header className="border-b border-gray-200 bg-white px-6 py-4">
        <h1 className="text-[22px] font-bold tracking-tight text-gray-900">{t('Matumizi')}</h1>
        <div className="mt-0.5 text-[13px] text-gray-500">{t('Pesa iliyotoka dukani, ili faida halisi iwe sahihi')}</div>
      </header>

      <div className="flex flex-col items-start gap-[18px] px-6 pt-[18px] xl:flex-row">
        {/* The month */}
        <section className="flex w-full min-w-0 flex-1 flex-col gap-3.5" aria-label={monthLabel(selected)}>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-4 rounded-2xl border border-gray-200 bg-white px-5 py-[18px]">
            <div className="min-w-[260px] flex-1">
              <div className="relative inline-block" ref={pickerRef}>
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={picker}
                  onClick={() => setPicker(p => !p)}
                  className="inline-flex h-[34px] cursor-pointer items-center gap-2 rounded-[9px] border border-gray-300 bg-white px-3 text-[13.5px] font-semibold text-gray-900 hover:bg-gray-50"
                  data-testid="month-picker"
                >
                  {monthLabel(selected)} <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {picker && (
                  <div role="listbox" className="absolute left-0 top-10 z-20 max-h-72 w-60 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
                    {months.map(key => {
                      const s = monthStartOf(key);
                      const v = sumOf(expenses.filter(e => inRange(e, s, addMonths(s, 1))));
                      return (
                        <button
                          key={key}
                          type="button"
                          role="option"
                          aria-selected={key === selected}
                          onClick={() => { setChosen(key); setPicker(false); }}
                          className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50 ${key === selected ? 'font-bold text-blue-700' : 'text-gray-800'}`}
                          data-month={key}
                        >
                          <span className="flex items-center gap-1.5">{key === selected && <Check className="h-3.5 w-3.5" />}{monthLabel(key)}</span>
                          <span className="tabular-nums text-gray-500">{money(v)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {loading
                ? <div className="mt-3 h-9 w-48 animate-pulse rounded bg-gray-200" />
                : <div className="mt-2.5 text-[32px] font-extrabold tracking-tight tabular-nums text-gray-900" data-testid="month-total">{money(total)}</div>}
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                {chip && <span className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${chip.tone}`} data-testid="month-chip">{chip.text}</span>}
                <span className="text-[13px] text-gray-500" data-testid="year-total">
                  {t('Matumizi ya mwaka {y}', { y: start.getFullYear() })}: <b className="text-gray-900">{money(yearTotal)}</b>
                </span>
              </div>
            </div>
            <div className="min-w-[260px] flex-1" role="img" aria-label={t('Matumizi ya miezi 6')}>
              <div className="mb-2 text-[12.5px] font-semibold text-gray-500">{t('Miezi 6')}</div>
              <div className="flex h-20 items-end gap-2.5">
                {six.map(s => (
                  <button
                    key={s.key}
                    type="button"
                    title={`${monthLabel(s.key)}: ${money(s.value)}`}
                    onClick={() => months.includes(s.key) && setChosen(s.key)}
                    className="flex h-full flex-1 cursor-pointer flex-col items-center justify-end gap-1"
                  >
                    <span className={`w-full rounded-t-[5px] ${s.key === selected ? 'bg-blue-700' : 'bg-blue-200'}`} style={{ height: s.value > 0 ? Math.max(4, Math.round((s.value / sixMax) * 58)) : 2 }} />
                    <span className="text-[11.5px] text-gray-500">{s.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* By category */}
          {byCat.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" data-testid="category-chips">
              {[null, ...byCat.map(([c]) => c)].map(c => {
                const on = category === c;
                return (
                  <button
                    key={c ?? 'all'}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setCategory(c)}
                    className={`h-[34px] cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'}`}
                  >
                    {c ? tData(c) : t('Zote')}
                  </button>
                );
              })}
            </div>
          )}

          {/* The expenses */}
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13.5px]" data-testid="expense-table">
                <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-3.5 py-2.5 text-left">{t('Tarehe')}</th>
                    <th className="px-3.5 py-2.5 text-left">{t('Kundi')}</th>
                    <th className="px-3.5 py-2.5 text-left">{t('Maelezo')}</th>
                    <th className="px-3.5 py-2.5 text-left">{t('Aliyerekodi')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Kiasi')}</th>
                    {boss && <th className="w-20 px-3.5 py-2.5"><span className="sr-only">{t('Vitendo')}</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [0, 1, 2].map(i => <tr key={i}><td colSpan={6} className="px-3.5 py-3"><div className="h-5 animate-pulse rounded bg-gray-100" /></td></tr>)
                  ) : shown.length === 0 ? (
                    <tr><td colSpan={6} className="px-3.5 py-10 text-center text-sm text-gray-500">{t('Hakuna matumizi mwezi huu.')}</td></tr>
                  ) : shown.map(e => {
                    const L = look(e.category);
                    const who = e.user_id ? people?.get(e.user_id) : undefined;
                    return (
                      <tr key={e.id} className={`border-t border-gray-100 ${editing?.id === e.id ? 'bg-blue-50' : 'hover:bg-gray-50'}`} data-expense={e.id}>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-gray-700">{shortDate(e.date)}</td>
                        <td className="px-3.5 py-2.5"><span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ${L.pill}`}><L.icon className="h-3 w-3" />{tData(e.category)}</span></td>
                        <td className="px-3.5 py-2.5 text-gray-900">{e.description && e.description !== NO_NOTE ? tData(e.description) : <span className="text-gray-400">—</span>}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-gray-700">{who || <span className="text-gray-400">—</span>}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold tabular-nums text-gray-900">{money(Number(e.amount) || 0)}</td>
                        {boss && (
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            <button type="button" onClick={() => startEdit(e)} aria-label={t('Badilisha {what}', { what: tData(e.category) })} className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"><Pencil className="h-[15px] w-[15px]" /></button>
                            <button type="button" onClick={() => handleDelete(e)} aria-label={t('Futa {what}', { what: tData(e.category) })} className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="h-[15px] w-[15px]" /></button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-between bg-gray-50 px-3.5 py-3 text-[13.5px] font-bold text-gray-900" data-testid="table-total">
              <span>{t('Matumizi {n}', { n: shown.length })}</span>
              <span className="tabular-nums">{t('Jumla {amount}', { amount: money(sumOf(shown)) })}</span>
            </div>
          </div>
        </section>

        {/* Record one, and where the money went */}
        <aside className="flex w-full flex-col gap-4 xl:w-[380px] xl:flex-none">
          {/* noValidate: the page says what is wrong in its own words (a future
              date, no category) instead of the browser's bubble. */}
          <form onSubmit={handleSave} noValidate aria-label={t('Rekodi matumizi')} className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-[18px] shadow-[0_8px_24px_rgba(15,27,51,0.06)]" data-testid="expense-form">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 text-base font-bold text-gray-900">{editing ? t('Badilisha matumizi') : t('Rekodi matumizi')}</h2>
              {editing
                ? <button type="button" onClick={resetForm} className="cursor-pointer text-[13px] font-semibold text-gray-600 hover:underline">{t('Ghairi')}</button>
                : <kbd className="rounded-md border border-b-2 border-gray-300 bg-gray-50 px-1.5 text-[11px] font-semibold text-gray-700">N</kbd>}
            </div>
            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-gray-500">
              {t('Kiasi')}
              <input
                ref={amountRef}
                type="text"
                inputMode="numeric"
                placeholder={`${currency === 'TZS' ? 'TSh' : currency} 0`}
                value={amount}
                onChange={e => setAmount(formatAmount(e.target.value))}
                className="h-[46px] rounded-[11px] border-2 border-blue-600 bg-white px-3.5 text-xl font-bold text-gray-900 outline-none"
                data-testid="form-amount"
              />
            </label>
            <div className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-gray-500">
              {t('Kundi')}
              <div role="listbox" aria-label={t('Kundi la matumizi')} className="grid grid-cols-3 gap-1.5">
                {CATEGORIES.map(c => {
                  const on = formCategory === c;
                  const L = look(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => setFormCategory(c)}
                      className={`flex h-9 cursor-pointer items-center justify-center gap-1 truncate rounded-[9px] border px-1 text-[13px] font-semibold ${on ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'}`}
                      data-category={c}
                    >
                      <L.icon className="h-3.5 w-3.5 flex-none" />{tData(c)}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-gray-500">
              {t('Maelezo (si lazima)')}
              <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder={t('mf. Nauli ya kuleta mzigo')} className="h-10 rounded-[10px] border border-gray-300 bg-white px-3 text-sm text-gray-900" data-testid="form-note" />
            </label>
            <label className="flex flex-col gap-1.5 text-[12.5px] font-semibold text-gray-500">
              {t('Tarehe')}
              <input type="date" value={date} max={dayKey(new Date())} onChange={e => setDate(e.target.value)} className="h-10 rounded-[10px] border border-gray-300 bg-white px-3 text-sm text-gray-900" data-testid="form-date" />
            </label>
            {formError && <p className="text-[13px] font-semibold text-red-600" data-testid="form-error">{formError}</p>}
            <button type="submit" disabled={saving} className="h-11 cursor-pointer rounded-[11px] bg-blue-600 text-[15px] font-bold text-white hover:bg-blue-700 disabled:opacity-60" data-testid="form-save">
              {editing ? t('Hifadhi mabadiliko') : t('Hifadhi')} <span className="text-[11.5px] opacity-85">Enter</span>
            </button>
          </form>

          <section aria-label={t('Pesa inaenda wapi')} className="rounded-2xl border border-gray-200 bg-white p-[18px]" data-testid="where">
            <h2 className="mb-3 text-base font-bold text-gray-900">{t('Pesa inaenda wapi')} · {monthNames()[start.getMonth()]}</h2>
            {byCat.length === 0 ? (
              <p className="text-[13px] text-gray-500">{t('Hakuna matumizi mwezi huu.')}</p>
            ) : (
              <>
                {byCat.map(([c, v]) => {
                  const share = total > 0 ? Math.round((v / total) * 100) : 0;
                  const prev = prevByCat.get(c) ?? 0;
                  const p = prev > 0 ? pct(v, prev) : null;
                  return (
                    <div key={c} className="mb-3" data-where={c}>
                      <div className="mb-1.5 flex items-baseline gap-2 text-[13.5px]">
                        <span className="flex-1 font-semibold text-gray-900">{tData(c)}</span>
                        {p !== null && p !== 0 && <span className={`text-xs font-semibold ${p > 0 ? 'text-amber-700' : 'text-green-700'}`}>{p > 0 ? `▲ ${p}%` : `▼ ${-p}%`}</span>}
                        <span className="font-bold tabular-nums text-gray-900">{money(v)}</span>
                        <span className="w-10 text-right text-gray-500">{share}%</span>
                      </div>
                      <div className="h-2 rounded bg-gray-100"><div className={`h-2 rounded ${look(c).bar}`} style={{ width: `${Math.max(2, share)}%` }} /></div>
                    </div>
                  );
                })}
                {riser && (
                  <p className="mt-1.5 text-[13px] leading-relaxed text-gray-700" data-testid="where-note">
                    {t('Matumizi ya {cat} yamepanda kutoka {a} hadi {b}. Angalia kama yote yalihitajika.', { cat: tData(riser.c), a: money(riser.prev), b: money(riser.v) })}
                  </p>
                )}
              </>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

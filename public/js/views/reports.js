import { api, qs } from '../api.js';
import {
  el, clear, money, qty as fmtQty, table, stat, toast, modal, dateTime, dateOnly,
  input, todayISO, startOfMonthISO, icon, ICONS,
} from '../ui.js';
import { showReceipt, printArea, methodLabel } from '../receipt.js';
import { state, can } from '../store.js';

const TABS = [
  { key: 'sales', label: 'Sales' },
  { key: 'statement', label: 'Statement' },
  { key: 'profit', label: 'Profit' },
  { key: 'products', label: 'Top products' },
  { key: 'categories', label: 'By category' },
  { key: 'transactions', label: 'Transactions' },
];

export default async function reportsView() {
  const wrap = el('div');
  let tab = 'sales';

  const fromInput = input({ type: 'date', value: startOfMonthISO() });
  const toInput = input({ type: 'date', value: todayISO() });
  const tabs = el('div.tabs');
  const content = el('div');

  const filterBar = el('div.toolbar',
    el('span.muted', { style: { fontSize: '12.5px' } }, 'From'),
    fromInput,
    el('span.muted', { style: { fontSize: '12.5px' } }, 'to'),
    toInput,
    el('button.btn.btn-sm', {
      onclick: () => {
        fromInput.value = todayISO();
        toInput.value = todayISO();
        load();
      },
    }, 'Today'),
    el('button.btn.btn-sm', {
      onclick: () => {
        fromInput.value = startOfMonthISO();
        toInput.value = todayISO();
        load();
      },
    }, 'This month'),
    el('div.spacer'),
    el('button.btn', { onclick: exportSales }, icon(ICONS.download), 'Export sales CSV')
  );

  wrap.append(filterBar, tabs, content);

  function renderTabs() {
    clear(tabs);
    for (const t of TABS) {
      tabs.appendChild(el('button.tab', {
        class: tab === t.key ? 'active' : '',
        onclick: () => { tab = t.key; renderTabs(); load(); },
      }, t.label));
    }
  }

  function range() {
    return qs({ from: fromInput.value, to: toInput.value });
  }

  async function load() {
    clear(content);
    filterBar.style.display = tab === 'statement' ? 'none' : '';
    content.appendChild(el('div.empty', el('p', 'Crunching the numbers…')));

    if (tab === 'sales') return loadSales();
    if (tab === 'statement') return loadStatement();
    if (tab === 'profit') return loadProfit();
    if (tab === 'products') return loadTopProducts();
    if (tab === 'categories') return loadCategories();
    return loadTransactions();
  }

  async function loadSales() {
    const data = await api.get(`/api/reports/sales${range()}`);
    clear(content);
    content.append(
      el('div.stat-row',
        stat('Revenue', money(data.total), `${data.count} sales`),
        stat('Net of tax', money(data.net), `tax ${money(data.tax)}`),
        stat('Cost of goods', money(data.cost)),
        stat('Gross profit', money(data.profit), `avg sale ${money(data.average_sale)}`, 'accent'),
        data.discount > 0 ? stat('Discounts given', money(data.discount), '', 'warn') : null
      ),
      el('div.grid.grid-2',
        el('div.card',
          el('div.card-head', el('h3', 'Day by day')),
          el('div.card-body.tight',
            table([
              { label: 'Day', render: (r) => dateOnly(r.day) },
              { label: 'Sales', num: true, render: (r) => r.count },
              { label: 'Total', num: true, render: (r) => money(r.total) },
              { label: 'Profit', num: true, render: (r) => el('span', { style: { color: r.profit >= 0 ? 'var(--ok)' : 'var(--danger)' } }, money(r.profit)) },
            ], data.by_day, { empty: 'No sales in this period' })
          )
        ),
        el('div',
          el('div.card', { style: { marginBottom: '16px' } },
            el('div.card-head', el('h3', 'By payment method')),
            el('div.card-body.tight',
              table([
                { label: 'Method', render: (r) => el('span.badge-pill', methodLabel(r.payment_method)) },
                { label: 'Sales', num: true, render: (r) => r.count },
                { label: 'Total', num: true, render: (r) => money(r.total) },
              ], data.by_method, { empty: 'Nothing sold yet' })
            )
          ),
          el('div.card',
            el('div.card-head', el('h3', 'By staff member')),
            el('div.card-body.tight',
              table([
                { label: 'Served by', render: (r) => r.user_name || '—' },
                { label: 'Sales', num: true, render: (r) => r.count },
                { label: 'Total', num: true, render: (r) => money(r.total) },
              ], data.by_user, { empty: 'Nothing sold yet' })
            )
          )
        )
      )
    );
  }

  async function loadStatement() {
    const dateInput = input({ type: 'date', value: todayISO() });
    const area = el('div#print-area.statement');
    const printBtn = el('button.btn.btn-primary', { onclick: () => printArea(area, '190mm') }, icon(ICONS.receipt), 'Print statement');

    const toolbar = el('div.toolbar',
      el('span.muted', { style: { fontSize: '12.5px' } }, 'Statement date'),
      dateInput,
      el('div.spacer'),
      printBtn
    );

    clear(content);
    content.append(toolbar, area);

    async function refresh() {
      clear(area).appendChild(el('div.empty', el('p', 'Building the statement…')));
      try {
        const data = await api.get(`/api/reports/statement?date=${encodeURIComponent(dateInput.value || todayISO())}`);
        clear(area).appendChild(statementPaper(data));
      } catch (err) {
        clear(area).appendChild(el('div.alert.danger', err.message));
      }
    }

    dateInput.addEventListener('change', refresh);
    await refresh();
  }

  function statementPaper(data) {
    const otherTotal = (summary) => summary.other.reduce((sum, row) => sum + Number(row.total), 0);
    const periodRows = [
      { label: 'Day', dates: dateOnly(data.periods.day.from), summary: data.summary.day },
      { label: 'Week', dates: `${dateOnly(data.periods.week.from)} - ${dateOnly(data.periods.week.to)}`, summary: data.summary.week },
      { label: 'Month', dates: `${dateOnly(data.periods.month.from)} - ${dateOnly(data.periods.month.to)}`, summary: data.summary.month },
    ];

    const otherBlock = data.summary.month.other.length
      ? el('div.statement-pay',
        el('h4', 'Other methods'),
        data.summary.month.other.map((row) => el('div',
          el('div.amount', money(row.total)),
          el('div.meta', `${methodLabel(row.method)} · ${row.count} sale${row.count === 1 ? '' : 's'}`)
        ))
      )
      : null;

    return el('div.statement-paper',
      el('div.statement-head',
        el('div.store', state.settings.store_name || 'Cyber POS'),
        state.settings.store_address ? el('div.line', state.settings.store_address) : null,
        state.settings.store_phone ? el('div.line', `Tel: ${state.settings.store_phone}`) : null,
        el('h2', 'Sales statement'),
        el('div.line', `For ${dateOnly(data.date)} · generated ${dateTime(data.generated_at)}`)
      ),

      el('h3', 'Day, week and month'),
      table([
        { label: 'Period', render: (row) => row.label },
        { label: 'Dates', render: (row) => row.dates },
        { label: 'Sales', num: true, render: (row) => row.summary.count },
        { label: 'Cash', num: true, render: (row) => money(row.summary.cash.total) },
        { label: 'M-Pesa', num: true, render: (row) => money(row.summary.mpesa.total) },
        { label: 'Other', num: true, render: (row) => money(otherTotal(row.summary)) },
        { label: 'Total', num: true, render: (row) => money(row.summary.total) },
      ], periodRows),

      el('h3', 'Cash and M-Pesa (this month)'),
      el('div.statement-payments',
        paymentCard('Cash', data.summary.month.cash),
        paymentCard('M-Pesa', data.summary.month.mpesa),
        otherBlock
      ),

      el('h3', 'Every product: sold and remaining'),
      table([
        {
          label: 'Product',
          render: (product) => el('div',
            el('div', { style: { fontWeight: '600' } }, product.name),
            product.sku ? el('div', { style: { fontSize: '10.5px', color: '#64748b' } }, product.sku) : null
          ),
        },
        { label: 'Category', render: (product) => product.category },
        { label: 'Today', num: true, render: (product) => fmtQty(product.sold_day) },
        { label: 'Week', num: true, render: (product) => fmtQty(product.sold_week) },
        { label: 'Month', num: true, render: (product) => fmtQty(product.sold_month) },
        { label: 'Revenue (month)', num: true, render: (product) => money(product.revenue_month) },
        { label: 'Remaining', num: true, render: (product) => `${fmtQty(product.stock)} ${product.unit || 'pc'}` },
      ], data.products, { empty: 'No active products' }),

      el('div.statement-foot',
        el('span', `Stock on hand: ${fmtQty(data.stock.units)} units · cost ${money(data.stock.cost_value)} · retail ${money(data.stock.retail_value)}`),
        el('span', 'Cash and M-Pesa are separate. Voided sales are excluded.')
      )
    );
  }

  function paymentCard(label, bucket) {
    return el('div.statement-pay',
      el('h4', label),
      el('div.amount', money(bucket.total)),
      el('div.meta', `${bucket.count} sale${bucket.count === 1 ? '' : 's'}`),
      label === 'Cash' && Number(bucket.change_due) > 0
        ? el('div.meta', `change given ${money(bucket.change_due)}`)
        : null
    );
  }

  async function loadProfit() {
    const data = await api.get(`/api/reports/profit${range()}`);
    clear(content);
    content.append(
      el('div.stat-row',
        stat('Revenue', money(data.revenue), 'excluding tax'),
        stat('Cost of goods', money(data.cost_of_goods)),
        stat('Gross profit', money(data.gross_profit), `${data.margin_pct}% margin`, 'accent'),
        stat('Expenses', money(data.expenses), '', 'warn'),
        stat('Net profit', money(data.net_profit), '', data.net_profit >= 0 ? 'accent' : 'danger')
      ),
      el('div.card',
        el('div.card-head', el('h3', 'How this is worked out')),
        el('div.card-body',
          el('p', { style: { margin: '0 0 10px', color: 'var(--text-2)', lineHeight: '1.75' } },
            'Profit uses the cost price recorded on each product at the moment it was sold, not today’s cost price. ',
            'Voided sales are excluded everywhere.'),
          el('p', { style: { margin: 0, color: 'var(--text-3)', fontSize: '12.5px' } },
            `Stock bought in this period: ${money(data.purchases)} (shown for reference - it is not an expense until those goods sell).`)
        )
      )
    );
  }

  async function loadTopProducts() {
    const { products } = await api.get(`/api/reports/top-products${range()}`);
    clear(content);
    content.appendChild(el('div.card',
      el('div.card-head', el('h3', 'Best selling products')),
      el('div.card-body.tight',
        table([
          { label: '#', render: (r, i) => i + 1, cls: 'muted' },
          { label: 'Product', render: (r) => el('div', el('div', { style: { fontWeight: '500' } }, r.name), r.sku ? el('div.muted', { style: { fontSize: '11.5px' } }, r.sku) : null) },
          { label: 'Sold', num: true, render: (r) => fmtQty(r.qty) },
          { label: 'Revenue', num: true, render: (r) => money(r.revenue) },
          { label: 'Profit', num: true, render: (r) => el('span', { style: { color: r.profit >= 0 ? 'var(--ok)' : 'var(--danger)' } }, money(r.profit)) },
        ], products, { empty: 'No sales in this period' })
      )
    ));
  }

  async function loadCategories() {
    const { categories } = await api.get(`/api/reports/by-category${range()}`);
    clear(content);
    content.appendChild(el('div.card',
      el('div.card-head', el('h3', 'Sales by category')),
      el('div.card-body.tight',
        table([
          { label: 'Category', render: (c) => c.category },
          { label: 'Items sold', num: true, render: (c) => fmtQty(c.qty) },
          { label: 'Revenue', num: true, render: (c) => money(c.revenue) },
        ], categories, { empty: 'No sales in this period' })
      )
    ));
  }

  async function loadTransactions() {
    const { sales } = await api.get(`/api/sales${range()}`);
    clear(content);
    content.appendChild(el('div.card',
      el('div.card-head', el('h3', 'Every transaction')),
      el('div.card-body.tight',
        table([
          { label: 'Invoice', render: (s) => el('code', s.invoice_no) },
          { label: 'When', render: (s) => dateTime(s.created_at) },
          { label: 'Customer', render: (s) => s.customer_name || el('span.muted', 'Walk-in') },
          { label: 'Served by', render: (s) => s.user_name || '—' },
          { label: 'Payment', render: (s) => el('span.badge-pill', methodLabel(s.payment_method)) },
          { label: 'Total', num: true, render: (s) => money(s.total) },
          {
            label: 'Status',
            render: (s) => s.status === 'void'
              ? el('span.badge-pill.danger', 'Voided')
              : el('span.badge-pill.ok', 'Completed'),
          },
          {
            label: '',
            actions: true,
            render: (s) => el('button.btn.btn-sm.btn-ghost', { onclick: () => showSale(s.id) }, 'Receipt'),
          },
        ], sales, { empty: 'No transactions in this period' })
      )
    ));
  }

  async function showSale(id) {
    const { sale } = await api.get(`/api/sales/${id}`);
    await modal({
      title: `Sale ${sale.invoice_no}`,
      wide: true,
      build: () => el('div',
        table([
          { label: 'Item', render: (i) => i.name },
          { label: 'Price', num: true, render: (i) => money(i.price) },
          { label: 'Qty', num: true, render: (i) => fmtQty(i.qty) },
          { label: 'Discount', num: true, render: (i) => money(i.discount) },
          { label: 'Total', num: true, render: (i) => money(i.total) },
        ], sale.items),
        el('div.stat-row', { style: { marginTop: '16px', marginBottom: '0' } },
          stat('Subtotal', money(sale.subtotal)),
          stat('Tax', money(sale.tax_amount)),
          stat('Total', money(sale.total), '', 'accent'),
          stat('Paid', money(sale.paid), `change ${money(sale.change_due)}`)
        ),
        sale.note ? el('div.alert.warn', { style: { marginTop: '14px', marginBottom: '0' } }, sale.note) : null
      ),
      actions: (close) => [
        can('canVoidSales') && sale.status === 'completed'
          ? el('button.btn.btn-danger', { onclick: () => voidSale(sale, close) }, 'Void sale')
          : null,
        el('button.btn.btn-primary', { onclick: () => { close(true); showReceipt(sale, state.settings); } }, 'Show receipt'),
      ].filter(Boolean),
    });
  }

  async function voidSale(sale, close) {
    const reasonInput = el('textarea.input', { placeholder: 'Why is this sale being voided?' });
    await modal({
      title: `Void ${sale.invoice_no}`,
      narrow: true,
      build: () => el('div',
        el('div.alert.warn', 'Voiding puts the stock back on the shelf. The sale stays in the records marked as voided.'),
        el('div.field', el('label', 'Reason'), reasonInput)
      ),
      actions: (closeVoid) => [
        el('button.btn', { onclick: () => closeVoid(false) }, 'Cancel'),
        el('button.btn.btn-danger', {
          onclick: async () => {
            try {
              await api.post(`/api/sales/${sale.id}/void`, { reason: reasonInput.value.trim() });
              toast(`${sale.invoice_no} voided`);
              closeVoid(true);
              close(true);
              await load();
            } catch (err) {
              toast(err.message, 'err');
            }
          },
        }, 'Void this sale'),
      ],
    });
  }

  async function exportSales() {
    try {
      const text = await fetch(`/api/reports/export.csv${range()}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('cyberpos_token')}` },
      }).then((r) => r.text());
      const blob = new Blob([text], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: `cyberpos-sales-${fromInput.value}_to_${toInput.value}.csv` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Sales exported');
    } catch {
      toast('Could not export sales', 'err');
    }
  }

  fromInput.addEventListener('change', load);
  toInput.addEventListener('change', load);

  renderTabs();
  await load();
  return wrap;
}
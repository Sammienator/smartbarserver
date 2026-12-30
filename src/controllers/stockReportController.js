const MenuItem = require("../models/MenuItem");
const Order = require("../models/Order");
const StockAddition = require("../models/StockAddition");

const LABELS = {
  new: "New item", restock: "Restock", breakage: "Breakage",
  customer_return: "Customer return", supplier_return: "Return to supplier", count: "Count correction",
};

// GET /api/admin/stock-report?start=YYYY-MM-DD&end=YYYY-MM-DD (Kenyan time)
async function stockReport(req, res) {
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const start = req.query.start || today;
  const end = req.query.end || start;
  const from = new Date(`${start}T00:00:00.000+03:00`);
  const to = new Date(`${end}T23:59:59.999+03:00`);
  if (isNaN(from) || isNaN(to) || from > to) {
    return res.status(400).json({ error: "Invalid date range" });
  }

  const [menu, orders, moves, first] = await Promise.all([
    MenuItem.find().sort({ category: 1, name: 1 }),
    Order.find({ createdAt: { $gte: from } }),
    StockAddition.find({ at: { $gte: from } }),
    StockAddition.findOne().sort({ at: 1 }),
  ]);

  // Every stock change since `from`, grouped by item.
  const events = new Map(menu.map((m) => [String(m._id), []]));
  const names = new Map(menu.map((m) => [String(m._id), m.name]));
  const cash = { total: 0, mpesa: 0, card: 0 };
  for (const m of moves) {
    const label = LABELS[m.type] || (m.reason ? "Adjustment" : "Stock added");
    events.get(String(m.menuItem))?.push({ at: m.at, type: label, change: m.qty, note: m.reason || "" });
  }
  for (const o of orders) {
    const type = o.status === "completed" ? "Sale" : o.status === "cancelled" ? "Cancelled order" : "Open order";
    for (const i of o.items) {
      const id = String(i.menuItem);
      if (!events.has(id)) events.set(id, []); // item since deleted
      if (!names.has(id)) names.set(id, `${i.name} (deleted)`);
      events.get(id).push({ at: o.createdAt, type, change: -i.quantity, note: "" });
      if (o.status === "completed" && o.createdAt <= to) {
        const value = i.price * i.quantity;
        cash.total += value;
        cash[o.paymentMethod] = (cash[o.paymentMethod] || 0) + value;
      }
    }
  }

  const stock = new Map(menu.map((m) => [String(m._id), m.stockQty]));
  const items = [];
  for (const [id, list] of events) {
    if (!list.some((e) => e.at <= to)) continue;
    // Work back from today's stock. Unknown for deleted items.
    const forward = stock.has(id) ? stock.get(id) - list.reduce((sum, e) => sum + e.change, 0) : null;
    let balance = forward;
    const lines = list
      .filter((e) => e.at <= to)
      .sort((a, b) => a.at - b.at)
      .map((e) => ({ ...e, balance: balance === null ? null : (balance += e.change) }));
    items.push({ name: names.get(id), forward, lines });
  }

  const current = menu
    .filter((m) => m.stockQty > 0)
    .map((m) => ({ name: m.name, qty: m.stockQty, price: m.price, value: m.stockQty * m.price }));
  const totals = current.reduce((t, r) => ({ qty: t.qty + r.qty, value: t.value + r.value }), { qty: 0, value: 0 });

  return res.json({ start, end, trackingSince: first?.at || null, cash, items, current, totals });
}

module.exports = { stockReport };

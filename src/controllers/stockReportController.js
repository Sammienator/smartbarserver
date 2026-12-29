const MenuItem = require("../models/MenuItem");
const Order = require("../models/Order");
const StockAddition = require("../models/StockAddition");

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

  // Stock leaves when an order is placed, so everything since `from` is needed.
  const [items, orders, additions, first] = await Promise.all([
    MenuItem.find().sort({ category: 1, name: 1 }),
    Order.find({ createdAt: { $gte: from } }),
    StockAddition.find({ at: { $gte: from } }),
    StockAddition.findOne().sort({ at: 1 }),
  ]);

  const rows = new Map();
  const blank = (name) => ({ name, added: 0, adjusted: 0, sold: 0, unsold: 0, cash: 0, addedAfter: 0, outAfter: 0, current: null });
  for (const i of items) rows.set(String(i._id), { ...blank(i.name), current: i.stockQty });
  const cash = { total: 0, mpesa: 0, card: 0 };

  for (const a of additions) {
    const r = rows.get(String(a.menuItem));
    if (r) r[a.at > to ? "addedAfter" : a.reason ? "adjusted" : "added"] += a.qty;
  }
  for (const o of orders) {
    for (const i of o.items) {
      const id = String(i.menuItem);
      if (!rows.has(id)) rows.set(id, blank(i.name)); // item since deleted
      const r = rows.get(id);
      if (o.createdAt > to) r.outAfter += i.quantity;
      else if (o.status === "completed") {
        const value = i.price * i.quantity;
        r.sold += i.quantity;
        r.cash += value;
        cash.total += value;
        cash[o.paymentMethod] = (cash[o.paymentMethod] || 0) + value;
      } else r.unsold += i.quantity; // open or cancelled
    }
  }

  const result = [...rows.values()].map(({ current, addedAfter, outAfter, ...r }) => {
    const closing = current === null ? null : current - addedAfter + outAfter;
    const opening = closing === null ? null : closing + r.sold + r.unsold - r.added - r.adjusted;
    return { ...r, opening, closing };
  });

  return res.json({ start, end, trackingSince: first?.at || null, cash, rows: result });
}

module.exports = { stockReport };

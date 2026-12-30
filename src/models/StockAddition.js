const mongoose = require("mongoose");

// One row each time stock is added (new item, restock) or adjusted.
const schema = new mongoose.Schema({
  menuItem: { type: mongoose.Schema.Types.ObjectId, ref: "MenuItem", required: true },
  qty: { type: Number, required: true },
  type: { type: String, enum: ["new", "restock", "breakage", "customer_return", "supplier_return", "count"] },
  reason: String, // set for adjustments, empty for restocks
  at: { type: Date, default: Date.now, index: true },
});

module.exports = mongoose.model("StockAddition", schema);

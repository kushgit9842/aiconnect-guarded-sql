export const schema = {
  products: { id: "INTEGER", name: "TEXT", price_cents: "INTEGER" },
  orders: {
    id: "INTEGER",
    product_id: "INTEGER",
    units: "INTEGER",
    ordered_on: "TEXT",
  },
};
export const orderDateDescription =
  "UTC timestamp at midnight in YYYY-MM-DDTHH:mm:ssZ format.";
export const products = [
  "Field notebook",
  "Pencil set",
  "Brass ruler",
  "Canvas pouch",
  "Desk tray",
  "Grid pad",
  "Ink refill",
  "Binder clips",
].map((name, i) => ({ id: i + 1, name, price_cents: 250 + i * 175 }));

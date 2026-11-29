const money = (amount, currency) => amount == null ? "—" :
  new Intl.NumberFormat("pl-PL", { style: "currency", currency }).format(amount);
const accounts = { VAT: "Rachunek VAT", CURRENT: "Rachunek bieżący" };

export default function BankOperationRows({ items, currency = "PLN" }) {
  return <ul className="mt-2 divide-y divide-white/10 text-sm">
    {items.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
      <span className="min-w-0 break-words">{row.bookedAt.slice(0,10)} · {row.counterparty || row.description || "Operacja bankowa"}
        {row.counterparty && row.description && <span className="block text-slate-400">{row.description}</span>}
        {row.invoice && <span className="block text-cyan-200">
          Faktura {row.invoice.invoiceNumber || "bez numeru"} · {money(row.invoice.netAmount,row.invoice.currency)} netto · {money(row.invoice.grossAmount,row.invoice.currency)} brutto · VAT {money(row.invoice.vatAmount,row.invoice.currency)}
        </span>}
      </span>
      <span>{money(row.amount,currency)} · {accounts[row.accountType] || "Inny rachunek"}</span>
    </li>)}
  </ul>;
}

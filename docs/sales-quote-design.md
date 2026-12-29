# Dekonica: professional quotation workflow (29 December 2026)

## Commercial and design evidence

The owner provided a PV calculator workbook, with separate sales/base generators, selectable standard/premium equipment and a calculation of unit price, markup and VAT. The financing worksheet also contains historical assumptions. Preserve the useful flow and distinguish internal costs from customer price, but do not transfer the previous PV price list, fixed subsidy amounts, tax or financing assumptions into new product offers.

Primary reference workflows:
- [Daikin installer tools](https://www.daikin.eu/content/internet/internet-pl/pl_pl/installers/software-downloads.html): equipment selection, load calculation and energy simulation; [Vaillant heat pump configurator](https://www.vaillant.pl/klienci-indywidualni/produkty-i-systemy/konfigurator-pomp-ciepla/) treats initial configuration as a starting point for professional selection.
- [SMA Sunny Design](https://www.sma.de/en/products/apps-software/sunny-design), [quick/detailed planning](https://manuals.sma.de/SDesign/en-US/14329245451.html) and [load profiles](https://manuals.sma.de/SDesign/en-US/14398233483.html): component selection, energy storage configuration and consumption profiles.
- [Fronius Solar.creator](https://www.fronius.com/en/solar-energy/solar-solutions/apps-software/solar-creator): project-level planning and reports.

Do not imply interoperability, licenses, technical sizing validation or provider integration. No manufacturer pricing or customer data imported.

## First release

One Sales entry in the simplified dashboard or the main navigation. Two choices, heat pump and energy storage. Quick total-cost calculation, optionally itemized cost (quantity × net unit price; explicit omitted items), target margin from sale price, net/VAT/gross, technical checklist and customer-only draft, entirely local. Missing costs prevent detailed-mode offer export. The VAT rate is user-confirmed. No guessed sizing, market price, discounts, subsidies, ROI, or taxes; no automatic sending or data persistence. Export excludes internal cost/margin fields and uses escaped customer scope.

Communication remains in the floating bubble; company selection uses a single header control. The fuller dashboard contains actual scoped bank and KSeF/project views without repeated menu sections. Keep Mielno-style individualized project shortcuts, with duplicates suppressed in the remaining project list.

## Next priorities for accurate production quoting

1. Approved supplier catalog (product/model, net price, currency, availability and validity dates, source document, terms, version and human approval). Separate company visibility and retail markup. No stale PV prices or assumed current vendor prices.
2. Residential and C&I technical parameters. PC: project OZC/heat load, verified output at relevant operating point, supply temperature, DHW, climate and installation conditions. Storage: usable vs nominal capacity, continuous/peak power, consumption/load series, PV and connection, EMS, backup, grid/fire requirements, installer validation. Technical design is distinct from commercial calculation.
3. Transparent scope/BOM with quantities, unit rates, freight, installation, electrical/hydraulic works, commissioning, design, warranty, contingency, exclusions; internal margin versus markup. Price source and date cannot be guessed.
4. Saved, tenant-isolated quote drafts and version history, partner approval, branded customer PDF (no margin/cost), offer follow-up only after human authorization. Test company roles, arithmetic, revision and export with synthetic data before production.
5. Savings/ROI scenarios only with explicit tariffs, verified usage profile, costs and assumptions; no promises of savings, unverified subsidies, credit or current tax rates.

## 29 December 2026: preliminary residential heat-load screening

The owner wants a quick building questionnaire rather than having to know the pump's kW in advance. The first step implements a transparent local load range. Reference ranges: [De Dietrich sizing calculator](https://dedietrich.pl/kalkulator/), checked 2026-12-29. UX benchmark: [STIEBEL ELTRON](https://www.stiebel-eltron.pl/pl/serwis/dobor-pompy-ciepla.html); technical design reference: [Panasonic Aquarea Designer manual](https://www.panasonicproclub.com/uploads/PL/software/manuals/PL_Panasonic_Aquarea_Designer-Online_Tool_User-guide_21_08_29.pdf). Screening area is intentionally limited to 20–300 m² ordinary houses; actual insulation, not age alone, determines the chosen range. No climate correction, DHW capacity or manufacturer-specific output is invented. Location/heating/CWU are optional notes for installer verification. An actual OZC can replace the screening range. The result is not the selected pump nameplate power. Applying an estimate adds a separately managed note to the draft; changing any inputs invalidates that note, and the salesperson can remove it. Installation scope, confirmed equipment rating and financial inputs remain mandatory. No external API or persistent writes.

Next: vetted model output curves at project design temperature and flow temperature, compatible accessories/installation quantities with verified current acquisition prices and source dates, explicit installer review and approval. Do not select by nominal A7/W35 alone or invent supplier prices. Larger installations require technical design.

## 29 December 2026: local firm price-list import

Company owner/admin uses one shared import in Dekonica > Sales. First worksheet of a local XLSX or semicolon-separated UTF-8 CSV using the provided header template. Each row represents a complete, priced installation package (PC or MAGAZYN), including actual equipment rating, storage kWh where relevant, eight explicit PLN net cost categories, margin, VAT, source, validity date, and client-facing scope. Empty costs, foreign currency, expired dates, duplicates and incorrect headers fail closed; zero is explicit. No formula evaluation, external service, AI or server upload. Invalid replacement preserves the previous valid import. Confirm a selected package and VAT, auto-populate existing quote and recalculate cost and sale on quantity/margin adjustments; replace a price list and the old package draft is blocked until selected from fresh data. Price source remains internal. State is local to the authenticated company sales view and cleared on reload/tenant change; durable role-gated catalogue with version/audit and flexible supplier mappings is a separate task, not provided by this first release. No automatic technical model recommendation yet; package rating does not prove cold-weather performance. User must verify model suitability and VAT. No real price lists are embedded in code.

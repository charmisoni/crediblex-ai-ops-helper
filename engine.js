/* CredibleX Ops checks engine: deterministic rules applied to fields that the AI (or a person) extracted from documents. */
const ENGINE = (() => {
  const FREEMAIL = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com'];
  const DOC_LABEL = {
    trade_licence: 'Trade licence', moa: 'MOA / AOA', eid: 'Emirates ID', passport: 'Passport', vat_cert: 'VAT certificate',
    bank_statements: 'Bank statements', board_resolution: 'Board resolution', audited_fs: 'Audited financials',
    buyer_list: 'Buyer list', supplier_list: 'Supplier list', mgmt_accounts: 'Management accounts', pos_statements: 'POS statements',
    application: 'Application form', invoice: 'Invoice', request: 'Drawdown request'
  };
  const normName = s => String(s || '').toLowerCase()
    .replace(/l\.l\.c\.?/g, 'llc').replace(/fz[\s-]*llc/g, 'fzllc').replace(/[^a-z0-9]/g, '');
  const normId = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const lev = (a, b) => {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  };
  const sim = (a, b) => { a = normName(a); b = normName(b); if (!a && !b) return 1; return 1 - lev(a, b) / Math.max(a.length, b.length); };
  const days = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

  function checkOnboarding(c, asOf) {
    const cap = c.captured, out = [], docs = Object.fromEntries(c.docs.map(d => [d.type, d]));
    const add = (rule, doc, severity, field, captured, found, msg) => out.push({ rule, doc, severity, field, captured, found, msg });
    for (const item of c.checklist) if (!docs[item.type]) add('missing', item.type, 'Fail', 'document', 'Required', 'Not submitted', `${item.label} is on the checklist but was not submitted`);
    for (const t of ['trade_licence', 'eid', 'passport']) {
      const e = docs[t] && docs[t].expiry; if (!e) continue;
      if (e < asOf) add('expired', t, 'Fail', 'expiry', `Valid on ${asOf}`, e, `${DOC_LABEL[t]} expired on ${e}`);
      else if (e < addDays(asOf, 60)) add('expiring', t, 'Review', 'expiry', `Valid 60+ days`, e, `${DOC_LABEL[t]} expires on ${e}, within 60 days`);
    }
    for (const d of c.docs) {
      const f = ['company_name', 'account_name', 'merchant_name'].find(k => d[k]); if (!f) continue;
      const s = sim(d[f], cap.company_name);
      if (s < 0.9) add('name_mismatch', d.type, 'Fail', f, cap.company_name, d[f], `Name on ${DOC_LABEL[d.type]} does not match the application`);
      else if (s < 1) add('name_minor', d.type, 'Review', f, cap.company_name, d[f], `Small spelling difference in the name on ${DOC_LABEL[d.type]}`);
    }
    const ids = [['trade_licence', 'licence_no', 'licence_no', 'Licence number'], ['vat_cert', 'trn', 'vat_trn', 'VAT TRN'],
      ['bank_statements', 'iban', 'iban', 'IBAN'], ['eid', 'eid_no', 'signatory_eid', 'Emirates ID number']];
    for (const [t, f, cf, lbl] of ids) if (docs[t] && docs[t][f] && normId(docs[t][f]) !== normId(cap[cf]))
      add('id_mismatch', t, 'Fail', f, cap[cf], docs[t][f], `${lbl} on ${DOC_LABEL[t]} differs from the application`);
    if (docs.vat_cert && docs.vat_cert.trn && !/^100\d{12}$/.test(normId(docs.vat_cert.trn)))
      add('format', 'vat_cert', 'Fail', 'trn', '15 digits starting 100', docs.vat_cert.trn, 'VAT TRN is not a valid 15-digit UAE TRN');
    if (docs.bank_statements && docs.bank_statements.iban && !/^AE\d{21}$/.test(normId(docs.bank_statements.iban)))
      add('format', 'bank_statements', 'Fail', 'iban', 'AE + 21 digits', docs.bank_statements.iban, 'IBAN is not a valid UAE IBAN');
    if (docs.trade_licence && docs.trade_licence.emirate && docs.trade_licence.emirate !== cap.emirate)
      add('emirate', 'trade_licence', 'Review', 'emirate', cap.emirate, docs.trade_licence.emirate, 'Emirate on the trade licence differs from the application');
    const idDocs = ['eid', 'passport'].filter(t => docs[t] && docs[t].name && sim(docs[t].name, cap.signatory_name) < 0.9);
    if (idDocs.length) add('signatory', idDocs[0], 'Fail', 'name', cap.signatory_name, docs[idDocs[0]].name,
      `ID documents belong to someone other than the named signatory (${idDocs.map(t => DOC_LABEL[t]).join(', ')})`);
    else {
      const named = [...((docs.moa && docs.moa.shareholders) || []), docs.moa && docs.moa.manager, docs.board_resolution && docs.board_resolution.signatory_name].filter(Boolean);
      if (named.length && !named.some(n => sim(n, cap.signatory_name) >= 0.9))
        add('authority', 'moa', 'Review', 'signatory', cap.signatory_name, named.join(', '), 'Signatory is not named in the MOA or board resolution');
    }
    if (docs.bank_statements && docs.bank_statements.months < 6)
      add('statements_short', 'bank_statements', 'Review', 'months', '6 months', docs.bank_statements.months + ' months', 'Fewer than 6 months of bank statements');
    if (docs.pos_statements && docs.pos_statements.months < 6)
      add('statements_short', 'pos_statements', 'Review', 'months', '6 months', docs.pos_statements.months + ' months', 'Fewer than 6 months of POS statements');
    if (docs.audited_fs && docs.audited_fs.year < Number(asOf.slice(0, 4)) - 1)
      add('stale_fs', 'audited_fs', 'Review', 'year', `${Number(asOf.slice(0, 4)) - 1} or later`, docs.audited_fs.year, 'Audited financials are out of date');
    for (const d of c.docs) if (d.conf != null && d.conf < 0.8)
      add('low_conf', d.type, 'Review', 'scan quality', '≥ 80% confidence', Math.round(d.conf * 100) + '%', `${DOC_LABEL[d.type]} was hard to read; check it by hand`);
    const dom = String(cap.registered_email || '').split('@')[1];
    if (FREEMAIL.includes(dom)) add('freemail', 'application', 'Review', 'registered email', 'Company domain', cap.registered_email, 'Registered email is a free-mail address');
    return { issues: out, status: status(out, ['Clear – send to Credit', 'Needs Ops review', 'Discrepancy – return to customer']) };
  }

  function checkDrawdown(dd, fac, ledger) {
    const inv = dd.invoice, out = [], pay = dd.product === 'Payables Financing';
    const add = (rule, doc, severity, field, captured, found, msg) => out.push({ rule, doc, severity, field, captured, found, msg });
    const cp = fac.counterparties.find(x => sim(x.name, dd.counterparty) >= 0.95);
    if (!fac.registered_emails.map(e => e.toLowerCase()).includes(String(dd.from_email).toLowerCase()))
      add('email', 'request', 'Fail', 'sender', fac.registered_emails.join(', '), dd.from_email, 'Request did not come from a registered email; verify by call-back before acting');
    if (!cp) add('counterparty', 'request', 'Fail', pay ? 'supplier' : 'buyer', fac.counterparties.map(x => x.name).join(', '), dd.counterparty, `${pay ? 'Supplier' : 'Buyer'} is not on the approved list`);
    if (normId(inv.invoice_no) !== normId(dd.invoice_no)) add('invno', 'invoice', 'Fail', 'invoice no', dd.invoice_no, inv.invoice_no, 'Invoice number on the document differs from the request');
    if (Math.abs(inv.total - dd.invoice_amount) > 1) add('amount', 'invoice', 'Fail', 'invoice total', fmt(dd.invoice_amount), fmt(inv.total), 'Invoice total differs from the amount in the request');
    if (Math.abs(inv.vat - inv.net * 0.05) > 1 || Math.abs(inv.net + inv.vat - inv.total) > 1)
      add('vat', 'invoice', 'Review', 'VAT', fmt(inv.net * 0.05) + ' (5%)', fmt(inv.vat), 'VAT is not 5% of the net amount, or the total does not add up');
    if (inv.currency !== dd.currency) add('currency', 'invoice', 'Review', 'currency', dd.currency, inv.currency, 'Invoice currency differs from the request');
    if (ledger.some(l => l.customer_id === dd.customer_id && normId(l.invoice_no) === normId(dd.invoice_no)))
      add('duplicate', 'request', 'Fail', 'invoice no', 'Not financed before', dd.invoice_no, 'This invoice has already been financed');
    const maxAdv = fac.advance_rate * inv.total;
    if (dd.requested_amount > maxAdv + 0.01) add('over_advance', 'request', 'Fail', 'requested amount', '≤ ' + fmt(maxAdv) + ` (${fac.advance_rate * 100}%)`, fmt(dd.requested_amount), 'Request is above the advance rate');
    const tenor = days(dd.request_date, dd.due_date);
    if (tenor > fac.max_tenor_days) add('tenor', 'invoice', 'Review', 'due date', `≤ ${fac.max_tenor_days} days`, `${tenor} days`, 'Tenor is longer than the facility allows');
    const age = days(dd.invoice_date, dd.request_date);
    if (age > 90) add('stale', 'invoice', 'Review', 'invoice date', '≤ 90 days old', `${age} days`, 'Invoice is more than 90 days old');
    const avail = fac.limit - fac.utilised, lim = [];
    if (dd.requested_amount > avail) lim.push(`facility headroom ${fmt(avail)}`);
    if (cp && dd.requested_amount > cp.limit) lim.push(`${pay ? 'supplier' : 'buyer'} limit ${fmt(cp.limit)}`);
    if (lim.length) add('limit', 'request', 'Fail', 'requested amount', lim.join('; '), fmt(dd.requested_amount), 'Request exceeds available limits');
    if (cp || !pay) {
      const want = pay ? cp.iban : fac.iban;
      if (normId(dd.beneficiary_iban) !== normId(want) || (pay && normId(inv.seller_iban) !== normId(dd.beneficiary_iban)))
        add('iban', 'request', 'Fail', 'beneficiary IBAN', want, dd.beneficiary_iban, 'Payout account differs from the account on file; possible payment fraud');
    }
    const seller = pay ? dd.counterparty : fac.name, buyer = pay ? fac.name : dd.counterparty;
    if (sim(inv.seller, seller) < 0.9 || sim(inv.buyer, buyer) < 0.9)
      add('party_name', 'invoice', 'Fail', 'seller / buyer', `${seller} → ${buyer}`, `${inv.seller} → ${inv.buyer}`, 'Parties on the invoice differ from the request');
    if (inv.conf != null && inv.conf < 0.8) add('low_conf', 'invoice', 'Review', 'scan quality', '≥ 80%', Math.round(inv.conf * 100) + '%', 'Invoice was hard to read; check it by hand');
    const adv = Math.min(dd.requested_amount, maxAdv), fee = adv * fac.discount_pct_30d / 100 * Math.max(tenor, 0) / 30;
    return { issues: out, funding: { maxAdv, adv, fee, net: adv - fee, tenor },
      status: status(out, ['Ready for Credit Admin authorisation', 'Needs Ops review', 'Hold – discrepancy to RM']) };
  }
  function status(out, [ok, review, fail]) { return out.some(i => i.severity === 'Fail') ? fail : out.length ? review : ok; }
  function fmt(n) { return 'AED ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  return { checkOnboarding, checkDrawdown, sim, DOC_LABEL, fmt, days };
})();
if (typeof module !== 'undefined') module.exports = ENGINE;

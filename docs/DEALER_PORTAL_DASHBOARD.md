# Dealer portal dashboard ("My leads today")

A phone-friendly, read-only daily view for each dealer, shown as a **widget web tab** inside the Zoho CRM client portal. Each dealer sees only their own queue. There are no other dealers, rankings or performance comparisons, which stay management-only. The CRM follow-up request feature is not part of this widget.

Source: `app/dealer.html`, `app/styles/dealer.css`, `src/dealer/`. Package: `npm run pack` produces `dist/TVS-PH-Dealer-Portal.zip` next to the two existing ZIPs. The Daily Operations and Executive Overview packages are unchanged. Local preview with synthetic data: `npm run dev`, then open `http://127.0.0.1:5000/app/dealer.html`.

## How data access works (verified Dec 15, 2026)

A probe widget web tab was shown to the **TVS PH Dealer Pilot** portal group for about 15 minutes. Signed in as test dealer *Dealer PH A*, `ZOHO.CRM.CONFIG.getCurrentUser` returned role **Portal User**, and both `ZOHO.CRM.API.getAllRecords` and COQL on Leads returned only that dealer's 2 leads (by Assigned PH Dealer Contact). So the portal's own visibility rule is the authorization boundary.

The widget therefore:

- loads the same SDK version the probe used (1.2) and reads Leads with `getAllRecords`, 200 per page, at most 10 pages. It applies no filter of its own and nothing in the URL selects a dealer;
- loads **no CRM data** unless the signed-in role is `Portal User`. A staff user opening the tab in CRM sees a notice and can show sample data instead;
- **fails closed**: if leads assigned to more than one dealer contact come back, it shows an error instead of the dashboard;
- reads no phone numbers, emails or addresses;
- lists any expected field that the portal profile does not return, so missing field permissions are visible rather than silently giving zero counts. It changes no field permissions.

## What the dealer sees

All times are Asia/Manila. "Open" means the workflow stage is not Closed, the lead stage is not Sold, Not Sold or Lost, and the latest outcome is not Not Interested, Invalid Contact or Sale Reported.

| Item | Rule | Status |
| --- | --- | --- |
| New today | `Created_Time` is today | Verified fields |
| Not yet contacted | Open, with no `First_Dealer_Update_At`, no `PH_Last_Dealer_Follow_up_At` and no outcome | Proposed rule |
| Past the 1-hour target | Not yet contacted and `PH_First_Contact_SLA_Due` has passed. If the SLA field is blank or hidden, 1 hour after creation is used | Proposed rule |
| Follow-ups overdue / due today | Contacted, open, and `Next_Action_Due` has passed / falls later today | Proposed rule |
| Sales this month | Outcome Sale Reported or stage Sold, dated by last dealer follow-up (else modified, else created) in this month. Not a verified-sale figure | Proposed rule |
| Next actions | Past target, overdue, first contact due, due today, Interested with no next date, then next 7 days | Proposed rule |
| Leads by latest update | Count of all assigned leads by `PH_Latest_Dealer_Outcome` (blank = "No update yet") | Verified fields |

"Open" on a next action tries `ZOHO.CRM.UI.Record.open`. Whether that works inside the portal is not yet verified. If it fails, the dealer is told to find the lead in the Leads tab.

## Install (each step needs Ysma's OK; nothing here changes existing setup)

1. **Upload as a new widget.** Setup › Developer Hub › Widgets › Create: name "TVS PH Dealer Portal", type Web Tab, Zoho hosting, upload `dist/TVS-PH-Dealer-Portal.zip`, Index Page `/widget.html`. Alternatively replace the file of the existing test widget "TEST PH Portal Probe". The existing Home widgets are not touched.
2. **Create a web tab** from that widget, visible to the Administrator profile only. Open it in CRM: it should show the staff notice and load no leads.
3. **Test with Dealer PH A** (needs a time-boxed OK, like the probe): add the tab to Dealer Pilot with View permission only, sign in as Dealer PH A on a phone, compare the counts with the portal Leads tab, then remove the tab again. Note any fields listed as not visible.
4. **Roll out** to real dealers only after Ysma's explicit approval: add the tab to the Dealer Pilot group with View permission. Nothing else in the group (modules, conditions, field permissions) changes.

Roll back: remove the tab from the portal group, then delete the web tab and widget.

## Open questions

- Confirm the "Sales this month" and "not yet contacted" definitions with Central CRM.
- If any listed field is hidden for the portal profile, decide whether to grant read access (a change to the existing portal setup, so Ysma's call) or accept the fallback.
- Check `Record.open` in the portal during step 3.

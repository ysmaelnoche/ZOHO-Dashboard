# Dealer portal dashboard ("My dealer dashboard")

A phone-friendly, read-only dashboard for each dealer, shown as a **widget web tab** inside the Zoho CRM client portal. Each dealer sees only their own leads. There are no other dealers, rankings or dealer comparisons: those stay management-only. The CRM "request a follow-up from the dealer" feature is deliberately not part of this widget.

Source: `app/dealer.html`, `app/styles/dealer.css`, `src/dealer/`. Package: `npm run pack` produces `dist/TVS-PH-Dealer-Portal.zip` next to the two existing ZIPs. The Daily Operations and Executive Overview packages are unchanged. Local preview with synthetic data: `npm run dev`, then open `http://127.0.0.1:5000/app/dealer.html`.

The dealer edition reuses the existing calculation code unchanged, so its numbers follow the same rules as the Central CRM dashboards:

- the "My leads" pipeline uses the action rules of `summarize()` from `src/data/dashboard.ts` (the Handoff Board);
- the period filter and reports use `executiveWindow()` and `summarizeExecutive()` from `src/data/executive.ts` (the Executive Overview);
- the activity chart uses `src/ui/activity-chart.ts`.

## Numbers checked against CRM (Dec 15, 2026)

Staff view, All time, compared with the Executive Overview dealer table (separate REST code path) and the Leads list: D&B Motors Antipolo 50 leads (list view filtered by dealer: 50), 19 with a first update, 4 follow-ups (2 overdue, 2 without a date), 2 Opportunity, 0 Sold. Dealer PH A 3 leads, 3 with a first update, 2 follow-ups, 1 Sold. Two lead records were opened and their dates, stage and dealer matched the dashboard. COQL returned one lead's Full_Name stale, so names are built from First Name + Last Name like CRM shows them.

## How data access works (verified Dec 15, 2026)

A probe widget web tab was shown to the **TVS PH Dealer Pilot** portal group for about 15 minutes. Signed in as test dealer *Dealer PH A*, `ZOHO.CRM.CONFIG.getCurrentUser` returned role **Portal User**, and both `ZOHO.CRM.API.getAllRecords` and COQL on Leads returned only that dealer's 2 leads (by Assigned PH Dealer Contact). So the portal's own visibility rule is the authorization boundary.

The widget therefore:

- loads the SDK version the probe used (1.2) and reads Leads with `getAllRecords`, 200 per page, at most 10 pages. It applies no dealer filter of its own and nothing in the URL selects a dealer;
- for a signed-in `Portal User`, reads only what the portal returns. A **staff user** opening the tab in CRM instead chooses a dealer: the widget then reads that dealer's leads with COQL (`ZOHO.CRM.API.coql`, verified in the probe) filtered on `Assigned_PH_Dealer_Contact = <dealer id>` and then limited to PH Workflow Stage With Dealer or Closed (the Dealer Pilot portal rule, `portalWorkflowStages`), so staff see exactly that dealer's dashboard with real numbers. Any returned lead for another contact stops the dashboard. Staff never see sample data in CRM;
- **fails closed**: if leads assigned to more than one dealer contact come back, it shows an error instead of the dashboard;
- reads no phone numbers, emails or addresses. "Open lead" hands over to the CRM record, where the portal's own field permissions apply;
- lists any expected field that the portal profile does not return, so missing field permissions are visible rather than silently giving zero counts. It changes no field permissions.

## What the dealer sees

All times are Asia/Manila. Filters: **Reporting period** (Last 7 days, Today, Last 30 days, This month, Last month, Choose month, Custom range, All time: the Executive Overview options and rules, including the prior-period comparison) and **Lead source**. The source filter applies to every section. The period applies to the performance, activity and results sections.

| Section | Rule | Status |
| --- | --- | --- |
| Leads received | Leads created in the period, with change vs the prior period (Executive cohort rule) | Same rule as Executive |
| Contacted | Leads received in the period with `First_Dealer_Update_At` recorded (Executive "First update recorded") | Same rule as Executive |
| Waiting for your first contact | Open leads received in the period with no update yet, not in Central Review or sale check (Executive "Waiting for first update"); also shows how many are past `PH_First_Contact_SLA_Due` (1 hour after creation if blank) | Same rule as Executive |
| Follow-ups in progress | Executive "follow-ups" rule for the period's leads: open, not in review or sale check, latest outcome Contacted - Interested / Follow-up Needed. Also shows overdue (`Next_Action_Due` passed) and no next date | Same rule as Executive |
| Sold | `Lead_Stage` = Sold (set by Central CRM after sale verification), share of leads received, sale reports still being checked (outcome Sale Reported, not yet Sold), change vs prior period | Verified stage value |
| My leads (pipeline) | Four lanes of the dealer's own leads, all dates. **Needs your action**: new leads awaiting first contact (same rule as the KPI, due at the SLA or 1 hour after arrival), follow-ups due today or overdue, leads flagged by Central CRM, interested leads with no next date; critical (overdue or flagged) first. **Opportunities in progress**: other open leads, Opportunity stage first, then by next follow-up date. **Sold · my customers**: sales the dealer reported (latest outcome Sale Reported or a Sale Verification flag, badge "Being verified") first, then `Lead_Stage` = Sold ("Sold"), newest first, with the customer's phone, product and city. Review shows phone, email, product, payment preference, buying timeline and city for any lead. **Lost**: closed leads with `Lead_Stage` Not Sold or Lost, newest first, with `Loss_Reason` (entered by Central CRM from the dealer's remarks); Review also shows the loss reason. Leads in Central Review are not shown. Search by name; 4 per lane page | Handoff Board action rules (changed Dec 15 at Ysma's request: the literal Handoff Board lanes showed Central CRM's own work) |
| New leads and my first updates | Executive activity chart and per-date counts | Same rule as Executive |
| What happened to my leads | Current sales stage and latest follow-up result of the period's leads, and lead sources with received, sold and sold rate | Same rules as Executive |

"Open lead" tries `ZOHO.CRM.UI.Record.open`. Whether that works inside the portal is not yet verified. If it fails, the dealer is told to find the lead in the Leads tab.

## Why sold leads are not shown from Accounts (read-only check, Dec 15, 2026)

Nothing was changed in CRM during this check.

- Workflow **PH - Close Sold Lead** (Leads, when Lead Stage changes to Sold) only updates PH Workflow Stage and PH - Next Action Due. It does not convert the lead.
- Function **PH_Set_Verified_Sale_Sold** sets Lead Stage to Sold after sale verification. It does not convert.
- Workflow **Create Contact from Lead** runs `Create_Contact_Record_v2`, which creates Contacts, not Accounts.
- The **Lead Nurturing** blueprint has a "Move to Sold" transition without a Convert action, and it applies to the Standard layout, not "TVS PH - Lead Management".
- Only 2 Accounts have Assigned PH Dealer Contact filled ("QA Verified Sale", Nov 3, and "Ysmael Testing", Oct 27). Both look like manual or test conversions.

So no automation converts PH sold leads to Accounts. Earlier Account records came from manual or test conversions. Converting would also move the record out of Leads and out of the dashboards' history. The customer list therefore reads Sold leads, which the dealer can already see. Making conversion automatic would be a CRM process change and is Ysma's decision.

## Install (each step needs Ysma's OK; nothing here changes existing setup)

Done Dec 15, 2026 with Ysma's OK: widget **"TVS PH - Dealer My Leads Today"** (Web Tab, Zoho hosting, Index Page `/widget.html`) and web tab **"My Leads Today"** (Administrator profile). On Ysma's instruction the tab was added to **TVS PH Dealer Pilot** (View only) for all dealers and stays there. The only other portal group, "Client Portal", has staff logins and links leads by Dealer Name, so it does not get the tab.

1. **Update the widget file**: edit the widget and upload the new `dist/TVS-PH-Dealer-Portal.zip`. Open the tab in CRM, choose a dealer and compare with the Leads list filtered on that dealer.
2. **Test with Dealer PH A** (time-boxed OK needed): add the tab to Dealer Pilot with View permission only, sign in as Dealer PH A, compare the counts with the portal Leads tab, then remove the tab again. Note any fields listed as not visible.
3. **Roll out** to real dealers only after Ysma's explicit approval: add the tab to the Dealer Pilot group with View permission. Nothing else in the group (modules, conditions, field permissions) changes.

Roll back: remove the tab from the portal group, then delete the web tab and widget.

## Open questions

- If any listed field is hidden for the portal profile, decide whether to grant read access (a change to the existing portal setup, so Ysma's call) or accept the fallback.
- Check `Record.open` in the portal during step 2.
- Decide whether sold leads should be converted to Accounts again (see above).

## Closed leads in the portal (Dec 18, 2026)

Ysma reported that a sale did not appear under Sold. Cause: the Dealer Pilot group showed dealers only leads with **PH Workflow Stage = With Dealer**. When Central CRM verifies a sale (button "Verify Reported Sale") the lead becomes Sold and **Closed**, so it left the dealer's portal and dashboard. Lost leads left the same way, which also lowered the dealer's all-time numbers. With Ysma's decision, the Leads condition is now **PH Workflow Stage is With Dealer or Closed** (nothing else in the group changed). Dealers can also open their closed leads in the Leads tab.

Customer detail fields (API names checked in Setup > API names, portal field permissions checked in the group): `Phone`, `Email`, `Product`, `Payment_Preference`, `Customer_Purchase_Timeline`, `City`. They are optional: a hidden field leaves its detail blank.

Loss reason: `Loss_Reason` (picklist) was turned on **read-only** in the Dealer Pilot group's Leads field permissions on Dec 18 (Ysma asked for it on the lead page). No other field permission changed.

## Sold and Lost tags (Dec 18, 2026)

At Ysma's request, workflow rule **PH - Tag Closed Lead Outcome** (Leads, active) tags closed leads automatically. It adds tags only and changes no field.

- When: a lead is edited and **Lead Stage** is modified (any value).
- Condition 1: Layout is TVS PH - Lead Management AND Lead Stage is Sold: add tag **Sold** (green), remove tag **Lost**.
- Condition 2: Layout is TVS PH - Lead Management AND Lead Stage is Not Sold or Lost: add tag **Lost** (grey), remove tag **Sold**.
- Verified: the Verify Reported Sale kiosk runs `PH_Set_Verified_Sale_Sold`, which updates `Lead_Stage` with `trigger: ["workflow"]`, so verified sales fire this rule. Lead Stage picklist checked: Prospect, Sales follow-up, Opportunity, Sold, Not Sold, Lost.
- Not done: leads closed before Dec 18 have no tag (workflows run on later edits only). The older "Lost Lead" tag was left alone.
- The dashboard's Sold and Lost badges come from Lead Stage, the same rule, so they are right for old leads too.

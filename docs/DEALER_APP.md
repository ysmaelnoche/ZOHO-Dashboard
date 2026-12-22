# Dealer app (portal v2)

The TVS-branded app dealers will use inside the Zoho CRM portal, as a widget web tab. It covers the customers to call today, logging a call, all customers, and results. Help from TVS (Zoho Desk) says "Coming soon" because Desk has no dealer flow yet.

**Not live.** The live tab "My Leads Today" still uses the `dealer` package (`docs/DEALER_PORTAL_DASHBOARD.md`). This is a separate package, and that one is unchanged.

Source: `app/portal.html`, `app/styles/portal.css`, `src/portal/`. Preview with sample data: `npm run dev`, then open `http://127.0.0.1:5000/app/portal.html`. Package: `npm run pack` writes `dist/TVS-PH-Dealer-App.zip`.

## What it reads

- **Leads:** the readers in `src/dealer/zoho.ts`, unchanged. The portal's own record rule decides which leads a dealer sees, and leads for more than one dealer stop the app.
- **PH Dealer Follow-ups:** for the customer history and the call calendar. If the portal profile cannot read them, both are left out.
- **Staff in CRM** choose a dealer and can look, but cannot save.

## Lists

`customers()` in `src/portal/model.ts` uses the rules of `pipeline()` in the live dashboard and renames the lanes: To call, Following up, Bought, Didn't buy. One difference: when the next step is with TVS, the customer leaves "To call". That applies to a wrong number, a request for help, not interested, and two calls in a row with no answer.

Results use `summarizePerformance()`, so received, called and sold match the live dashboard. "Interested" counts customers whose latest outcome is Interested or Sale Reported, or whose stage is Opportunity or Sold.

## What it writes

One thing only: a new PH Dealer Follow-ups record when the dealer presses Save. It never edits a lead. The existing CRM workflows update the lead.

| Dealer sees | `Follow_up_Outcome` | Also saved |
| --- | --- | --- |
| Interested | Contacted - Interested | Next follow-up date |
| Call back later | Contacted - Follow-up Needed | Next follow-up date |
| No answer | No Answer | Next working day, or no date after the second no answer |
| Bought a unit | Sale Reported | Unit, in Remarks |
| Not interested | Not Interested | Reason, in Remarks |
| Wrong number | Invalid Contact | |
| I need help from TVS | Assistance Needed | What they need, in Remarks |

- Reminders are set for 10:00 AM Manila time. "Next working day" skips Sundays only, and the dealer can change the date.
- **The outcome is saved under the name Zoho displays.** The field metadata lists "Contacted - Not Interested" as the internal value of "Contacted - Follow-up Needed", and saving that value stored the wrong outcome on a TEST lead (Dec 22, 2026). Before each save the app checks that the name still exists, and stops if it does not.
- If Zoho gives no clear answer, the app says it is not sure and asks the dealer to check before saving again.

## Checked in the portal (Dec 22, 2026, test group, Dealer PH A)

- Reading leads and follow-ups, and creating a follow-up with `insertRecord`. The workflows then filled in the first dealer update, next action date, latest outcome and remarks.
- The Leads tab must stay visible: without it, reads fail with "permission denied".

## Still to check in the test portal before go-live

- Each of the seven outcomes, saved from this app under its displayed name.
- Calling and texting from a phone, and the widget's "Mobile Compatibility" setting.
- Proof of sale: the app does not upload `Sale_Verification_Proof`. It asks the dealer to keep the proof ready.

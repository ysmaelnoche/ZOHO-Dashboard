# Dealer follow-up request preview

Open **Daily Operations → Dealer follow-up → Request dealer follow-up**. Select individual dealer contacts or **Select all eligible dealers**, then choose **Preview emails**. Open **View leads and deadlines** under a draft to reconcile the message with the lead names and exact Manila deadlines. Customer names stay in the internal details.

The preview reads the complete snapshot already loaded from **PH - Central CRM Leads** across all lead dates and sources. It only includes workflow-enabled leads currently **With Dealer** and assigned to a dealer contact. Sale verification work is excluded. A lead counts once.

| Current lead status | Action shown | Date used |
| --- | --- | --- |
| Blank outcome and no recorded dealer activity | Contact the lead and record an outcome | `PH_First_Contact_SLA_Due` |
| Blank outcome with recorded dealer activity | Record the outcome of the dealer update | `Next_Action_Due` when recorded |
| `Contacted - Follow-up Needed` or `Contacted - Interested` | Follow up and record the result | `Next_Action_Due` |

At the snapshot time, a deadline that has passed is **Past due**. A remaining deadline on the same Manila date is **Due today**. Future Manila dates are **Upcoming**. Blank deadlines are **No date**. Upcoming leads are opt-in. Refresh closes the preview so a user starts a new draft from the latest snapshot.

## Controlled test in Zoho

1. Back up the existing Daily Operations ZIP. Upload `TVS-PH-Daily-Operations-escalation-pilot.zip` to the existing test widget and keep the Index Page `/widget.html`.
2. Assign a clearly labeled test lead to your test dealer using the normal CRM workflow. Check where the existing assignment notifications go before assigning it.
3. With the outcome blank, confirm the lead appears under the dealer and verify the first-contact deadline. Record `Contacted - Follow-up Needed` in the kiosk and set **Next Action Due**. Refresh the dashboard and check that the lead now appears as a follow-up with the new deadline. Include upcoming follow-ups if the date is after today.
4. Compare the lead count and deadlines with the source view and check the email preview.

The draft is grouped by `Assigned_PH_Dealer_Contact`. When the escalation function is configured, **Check recipients** recomputes the selected workload from Zoho. The dealer path uses registered `PH_Dealer_Email` and merges contacts that share an address. The manager path groups leads by `PH_Area_Sales_Manager` and resolves the lookup using its verified target module. The lead query used to load the dashboard stays the same. See the [sending and audit setup](DEALER_ESCALATION_SETUP.md).

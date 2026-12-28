# Dealer and Area Sales Manager escalation

Sending is switched off in the packaged widget. Set `emailSendingEnabled` in `src/live-settings.ts` to `true` only for an approved test build.

Daily Operations has two destinations under **Request dealer follow-up → Send to**. Select dealers, choose **Selected dealers** or **Their Area Sales Managers**, then **Check recipients**. Review the verified email addresses, lead counts, missing outcomes, and past-due counts before confirming. The manager action is a separate, manual escalation for an unresolved or urgent case. Neither action edits leads, starts a schedule, or changes existing automations.

The widget calls one standalone Zoho CRM Function over the embedded request client's v8 OAuth endpoint. The function uses the authenticated organization and caller, checks the allowed Daily Operations audience, and rereads `PH - Central CRM Leads` with user scope. It resolves dealer mailboxes from `PH_Dealer_Email` and manager mailboxes from the `PH_Area_Sales_Manager` lookup. The Deluge pilot stops if an eligible lead's recipient does not match the test inbox. It refuses a stale confirmation if the recipient, lead set, deadline, or recorded outcome changes.

## Set up the restricted request log

Create a **PH Dealer Escalations** custom module with API name `PH_Dealer_Escalations` and a text record name. Keep the module restricted to the PH operations team and administrators. The function writes only to this module and uses Zoho's Send Mail API on the corresponding log record. The operator must be allowed to read its field metadata. Retain the log under the organization's CRM retention policy.

| API name | Field type |
| --- | --- |
| `Name` | Text record name |
| `Email` | Recipient email, configured as the module's email field, with duplicates allowed |
| `Dispatch_Key` | Text, length 64, **Do not allow duplicate values** |
| `Request_Type` | Text for dealer or manager |
| `Delivery_State` | Text for Pending, Accepted, Rejected, or Unknown |
| `Lead_Count` | Integer |
| `Requested_By_ID` | Text, length at least 25 |
| `Lead_Snapshot` | Large multiline field, 32,000 characters |
| `Message_ID` | Text, length 255 |

Verify the generated API names in Zoho. Give the team read access and the ability to add Notes when acknowledging a request. Protect the dispatch key and send-state fields from manual edits. The function checks field metadata for the unique key before reserving an audit row. It permits one dispatch per recipient and request type per Manila calendar day. A pending or unknown record blocks a duplicate that day. Review the original record and its mail history before retrying after an uncertain result. A successful API response marks the message **Accepted**. Delivery and acknowledgement require separate evidence.

## Prepare a test-only send

1. Verify where `PH_Area_Sales_Manager` points in the Leads field setup. The function checks that the configured target matches the Leads field metadata before resolving recipients. The operator must be allowed to read that metadata for manager escalation. For a Users target, the user must be active. For Contacts, the function reads the verified Contact email. If it points to a different module, leave the manager path disabled until you confirm that module and its email field.
2. In **Setup → Developer Hub → Functions → Create Function**, select **Deluge → Standalone → Write Code (From Scratch)**. Use the display name **PH - Dealer Escalation** and API name `ph_dealer_escalation`. Paste the complete [Deluge function](../zoho-functions/ph_dealer_escalation/ph_dealer_escalation.ds) into the editor and save. In **Overview → REST API**, enable **OAuth 2.0** and leave **API Key** off. The Daily Operations escalation pilot widget already calls this function name on v8. Keep `/widget.html` as the widget Index Page.
3. Create a restricted CRM variable with API name `PH_Dealer_Escalation_Settings`. Set `mode` to `pilot` and `allowPilotSend` to `false`. Use the operator's CRM user record ID and the dealer's assigned contact record ID, both stored as strings. The Deluge pilot requires an individual `operatorIds` match and one approved test dealer per request. Use the registered test inbox for each route. The function verifies recipients against those addresses without redirecting mail intended for other dealers or managers. This example uses fictional IDs and addresses.

```json
{
  "mode": "pilot",
  "allowPilotSend": false,
  "operatorIds": ["301"],
  "profileIds": [],
  "auditModule": "PH_Dealer_Escalations",
  "sender": "central@example.test",
  "replyTo": "central@example.test",
  "managerTarget": "Users",
  "testDealerIds": ["201"],
  "testDealerInbox": "dealer@example.test",
  "testManagerInbox": "manager@example.test"
}
```

4. In your personal Home widget, select the test dealer and choose **Check recipients** for each destination. Use `TVS-PH-Daily-Operations-escalation-pilot.zip` on the existing test Home widget if you only have the preview build installed. For the manager check, the test lead's manager lookup must resolve to the approved test manager inbox. Confirm the recipient, count, and due dates against the test lead. Keep `allowPilotSend` set to `false` while checking setup.
5. After preview passes, ensure the test operator has permission to create and update records in the restricted request log and send email from the configured organization address. Deluge makes these calls with the signed-in user's permissions. Set `allowPilotSend` to `true` and send one test per destination. Verify the inbox, message ID, and request record. Confirm a second same-day send is blocked and changing an outcome after preview requires a new review. Test that a user outside `operatorIds` cannot check recipients or send.
6. Restore `allowPilotSend` to `false` after testing. Set `mode` to `disabled` or turn off the OAuth endpoint to stop preview and sends entirely. Deluge is pilot-only until its behavior has been verified in the CRM account.

## Record acknowledgement and progress

The email asks the dealer or manager to reply with the request reference. In the send results, choose **Open request** to open that record in CRM and add a Note with **who replied, when, what they agreed to do, and the next check-in**. Confirm the PH team can view request rows created by the function. The log's lead snapshot records which leads were in the request, with their outcomes, follow-up dates, and recorded activity at send time. An acknowledgement button in the Dealer Portal and automatic comparison against later lead changes are separate features.

## Local validation

Run `npm run test:escalation` for the Node reference implementation's mocked dispatch and audit tests. Run `npm test` for the widget and embedded SDK simulation, including the string output format the Deluge function returns. The Deluge source was translated locally for a mock check of both routes, paging, Manila deadlines, pilot restrictions, stale previews, uncertain mail responses, and duplicate dispatch. Synthetic examples validated map serialization and iteration in Zoho's public Deluge editor. That editor blocks `invokeapi` tasks, so save the full script in CRM to validate the authenticated calls. Step 4 verifies the authenticated request shape and field visibility before enabling mail. If the editor cannot save, capture the line number and error text.

Neither the local tests nor packaging access Zoho or send mail.

The Node artifacts are available for accounts that can create that runtime. `npm run build:escalation` generates the editor script in `dist/functions/upload` and the ZIP at `dist/ph_dealer_escalation.zip`. In TVS ASEAN, Zoho returned a function creation error across non-Deluge runtimes. The exact reason is unconfirmed.

[Widget function calls](https://www.zohocrm.dev/explore/widgets/v1.5/zrc_code_samples) · [Deluge runtime setup](https://www.zoho.com/crm/developer/docs/functions/getting-started/quickstart/create-serverless.html) · [User-based permissions](https://help.zoho.com/portal/en/community/topic/introducing-user-based-authentication-across-zoho-crm) · [Send Mail API](https://www.zoho.com/crm/developer/docs/api/v8/send-mail.html)

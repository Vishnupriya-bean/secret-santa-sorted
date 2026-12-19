# Secret Santa

A privacy-first **Secret Santa** web application built with **React + Tailwind CSS**, **Python AWS Lambda**, **Amazon API Gateway**, **Amazon Cognito**, **Amazon DynamoDB**, and **AWS Amplify**.

Organize Christmas gift exchanges across cities with surprise-safe match unwrapping, private wishlists, smart exclusions, and flexible delivery options—without spoiling who is gifting whom.

---

## Key Features

- **Three Clear Roles**
  - **Host** *(In-Person or Direct Delivery)*: Participates in the draw, manages keep-apart rules, can pass leadership (`Make Host`) via the participant `⋮` menu, and never sees anyone else's match.
  - **Organizer** *(Central Delivery)*: Dedicated non-participating coordinator who collects and distributes all gifts using the **Gift Delivery List** (`Gift ID`, Santa, Recipient, Give/Receive dates, and Sent/Received status). Role cannot be transferred.
  - **Member**: Joins via invite link, QR code, or 8-letter code, shares private wishlists, tracks **Gift Sent** and **Gift Received** checkboxes, and leaves with optional feedback before the leave deadline.

- **Delivery & Privacy Modes**
  - **Exchange Gifts in Person**, **Send Gifts Directly**, or **One Person Handles Delivery**
  - **Classic Secret Santa** (Santa sees your real name, wishlist, and profile **About** hobbies/interests) or **Mystery Mode** (Santa sees a fun mystery nickname and keeps notifications silent)
  - Optional last-year match prevention and configurable **Avoid matching with someone (max 1 per person)** rule

- **Constraint-Aware Matching at Scale (100+ Participants)**
  - Iterative BFS augmenting-path matching guarantees valid 1-to-1 assignments, detects impossible rules before the draw with exact explanations, supports up to 250 participants per group using batched DynamoDB `TransactWriteItems` (`<= 100` operations per transaction), and repairs matches with minimal disruption if someone drops out.

- **Privacy-Safe Gift Experience**
  - First-time-only gift-box unwrap animation with confetti (subsequent visits open directly to your match)
  - Preset anonymous Q&A prompts (no free-text chat; 1 reply + 1 edit max)
  - Privacy-filtered navigation **Notifications** bell (clears unread badge on click; **Mark all read** clears the list)
  - Password-protected sign-in (minimum 6 characters) keeping emails and addresses private

---

## Repository Structure

```text
.
├── backend/
│   ├── db.py                # Single-table DynamoDB repository, chunked transactions, auth, notifications
│   ├── lambda_function.py   # AWS Lambda router (SecretSantaAPI)
│   ├── local_dynamo.py      # In-memory DynamoDB stub for local dev & tests
│   ├── local_server.py      # Local HTTP adapter invoking lambda_handler
│   ├── matcher.py           # Constraint-aware bipartite matcher, impossibility witness, dropout repair
│   ├── models.py            # Enums, predefined Q&A keys, DynamoDB PK/SK/GSI key builders
│   ├── requirements.txt
│   └── tests/               # Unit, matcher, scale (120+ members), and API integration tests
├── frontend/
│   ├── public/images/       # Custom festive illustrations
│   ├── src/
│   │   ├── api/             # HTTP client
│   │   ├── auth/            # Tab-isolated auth session context
│   │   ├── components/      # Wizard, MatchRevealCard, InviteShareBar, NotificationBell, Modals
│   │   ├── pages/           # Home, MyGroups, GroupRoom, Wishlists, Profile, About
│   │   └── utils/           # Friendly labels & role badge helpers
│   ├── .env.example
│   ├── package.json
│   └── vite.config.js
├── infra/
│   └── template.yaml        # AWS SAM/CloudFormation for Cognito, HTTP API Gateway, and least-privilege IAM
└── scripts/
    ├── setup_db.py          # Creates/verifies GSI1 and sparse GSI2 on the DynamoDB table
    └── seed_sample_data.py  # Optional sample dataset seeder
```

---

## DynamoDB Single-Table Design (`SecretSanta`)

| Access Pattern | Index | Key Condition |
| :--- | :--- | :--- |
| Load user profile | Base Table | `PK = USER#<userId>`, `SK = PROFILE` |
| List user wishlists | Base Table | `PK = USER#<userId>`, `SK begins_with WISHLIST#` |
| Load full group state (paginated) | Base Table | `PK = GROUP#<groupId>` |
| Lookup user by email | `GSI1` | `GSI1PK = EMAIL#<email>`, `GSI1SK = USER` |
| Lookup group by 8-letter invite code | `GSI1` | `GSI1PK = INVITE#<code>`, `GSI1SK = META` |
| List user's active groups | `GSI1` | `GSI1PK = USER#<userId>`, `GSI1SK begins_with GROUP#` |
| Query overdue gift reminders | `GSI2` *(sparse)* | `GSI2PK = REMINDER#PENDING`, `GSI2SK <= <now>#...` |

---

## Local Development

### 1. Backend Setup & Tests

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.venv\Scripts\python.exe -m pytest backend\tests -v
```

Start the local Lambda API adapter (`http://127.0.0.1:8000`):

```powershell
.venv\Scripts\python.exe backend\local_server.py --port 8000
```

### 2. Frontend Setup & Production Build

```powershell
npm --prefix frontend install
npm --prefix frontend run dev -- --port 5173
```

To create a production build:

```powershell
npm --prefix frontend run build
```

---

## Deployment Overview

1. **Database Indexes:** Run `scripts/setup_db.py` with your AWS CLI profile to ensure `GSI1` and sparse `GSI2` exist on the `SecretSanta` DynamoDB table.
2. **Lambda Packaging & Stack Deployment:** Build and verify the production Lambda zip (`scripts/package_lambda.py`), preview the full deployment with `scripts/deploy_aws.py --allowed-origin https://<branch>.<appId>.amplifyapp.com` (dry-run by default; pass `--execute` only when ready to deploy `SecretSantaAPI` code, env vars `TABLE_NAME` / `ALLOWED_ORIGIN` / `CORS_MANAGED_BY_APIGW`, and `infra/template.yaml`).
3. **Frontend Hosting (AWS Amplify):**
   - In the **AWS Amplify** console (`ap-south-1` Mumbai, since Amplify Hosting is not available in `ap-south-2`), choose **Create new app** and connect your **GitHub** repository and branch.
   - Amplify automatically detects [`amplify.yml`](amplify.yml) at the repository root (`appRoot: frontend`, build command `npm run build`, output directory `dist`).
   - Add the 4 environment variables from [`frontend/.env.example`](frontend/.env.example) in **Hosting -> Environment variables** using the outputs from the backend CloudFormation stack:
     - `VITE_API_URL`: `ApiEndpoint` output from `infra/template.yaml` (no trailing slash)
     - `VITE_COGNITO_REGION`: AWS region of the Cognito User Pool (e.g. `ap-south-2`)
     - `VITE_COGNITO_USER_POOL_ID`: `UserPoolId` output from `infra/template.yaml`
     - `VITE_COGNITO_CLIENT_ID`: `UserPoolClientId` output from `infra/template.yaml`
   - Under **Hosting -> Rewrites and redirects**, add the SPA rewrite rule from [`infra/amplify-rewrites.json`](infra/amplify-rewrites.json) (rewrite non-file routes to `/index.html` with status `200 (Rewrite)`) so refreshes on `/groups/<id>`, `/wishlists`, `/profile`, and `/about` work cleanly.
   - Once Amplify assigns your `https://<branch>.<appId>.amplifyapp.com` origin, pass that exact origin (without a trailing slash) as `AllowedOrigin` to `scripts/deploy_aws.py` so API Gateway and Lambda CORS allow your live frontend.

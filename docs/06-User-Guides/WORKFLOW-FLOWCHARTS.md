# Workflow Flowcharts

Simple end-to-end flowcharts of how **Tiketa 2.0** works.

---

## 1. Employee Ticket Intake & Tracking (`/report`)

```mermaid
flowchart TD
    Start["Employee opens /report"] --> Choice{"What do you want to do?"}

    Choice -->|"Track a ticket"| Track["Enter Ticket Code (e.g. T-2612-0005)"]
    Track --> PublicView["See current status & date submitted"]
    PublicView -->|"View full details or chat"| VerifyBox["Enter ID / NE-xxxx + Email to unlock"]

    Choice -->|"Create Ticket or My Tickets"| EnterID["Enter Employee ID (1042) or NE-0001 + Email"]
    EnterID --> CheckMatch{"Valid & has email on file?"}
    CheckMatch -->|"No"| RetryWait["Generic error shown (3 tries = 15-min cooldown)"]
    CheckMatch -->|"Yes"| Locked["Company, Terminal & Dept auto-locked"]

    Locked -->|"My Tickets"| MyList["View all past tickets grouped by date"]
    Locked -->|"Create Ticket"| ForWho{"Who has the problem?"}
    ForWho -->|"Myself"| FillForm["Pick category + describe issue (10+ chars)"]
    ForWho -->|"Coworker"| PreviewCoworker["Enter coworker ID -> Preview name & terminal"]
    PreviewCoworker --> FillForm
    FillForm --> Submitted["Ticket Created (OPEN) + Save Ticket Code"]
```

---

## 2. Ticket Lifecycle (`OPEN` → `CLOSED`)

```mermaid
stateDiagram-v2
    [*] --> OPEN : Submitted by Employee or Walk-in Intake

    OPEN --> PROG : IT Claims / Assigned / Scheduled Visit
    note right of PROG
        Tech clicks Start Repairing to run timer.
        Can Pause & Resume if interrupted.
    end note

    PROG --> RESL : IT Marks Resolved (Remote or On-Site)
    note right of RESL
        1-hour auto-close timer starts.
        1-hour verification email sent if email exists.
        No email? Resolves cleanly without blocking.
    end note

    RESL --> CLSD : Employee confirms done
    RESL --> CLSD : No reply after 1 hour (Auto-Closed)
    RESL --> CLSD : Admin / Supervisor force-closes after 1 hour

    RESL --> PROG : Reopened within 1 hour
    CLSD --> PROG : Reopened within 1 hour of close
```

---

## 3. Shared Calendar & Branch Scheduling

```mermaid
flowchart TD
    Cal["Open Shared Calendar"] --> Action{"Who are you?"}

    Action -->|"Supervisor / Admin"| NewVisit["Click Schedule Visit -> Pick tech, terminal, date & task"]
    NewVisit --> Dispatch{"Create ticket too?"}
    Dispatch -->|"Yes"| Both["Adds visit to Calendar + active ticket to Tech Workbench"]
    Dispatch -->|"No"| CalOnly["Adds Calendar visit only"]

    Cal --> ClickCard["Click a technician avatar on a date"]
    ClickCard --> Colors["Gray = Done | Yellow ring = Missed past date | Orange/Normal = Active"]

    ClickCard -->|"IT / Intern requests date change"| Req["Submit Reschedule Request (Pending)"]
    Req --> Review["Supervisor / Admin Reviews"]
    Review -->|"Approve"| Moved["Ticket date updated"]
    Review -->|"Reject"| Kept["Original date kept + note"]
```

---

## 4. Non-Employee (`NE-0001`) to Regular Employee

```mermaid
flowchart LR
    WalkIn["Person has no HR ID yet"] --> Register["Staff clicks Register Non-Employee"]
    Register --> AutoNE["System auto-assigns NE-0001"]
    AutoNE --> UseKiosk["Tickets logged under NE-0001"]
    UseKiosk -->|"Later gets official HR ID"| Promote["Admin clicks Promote to Employee"]
    Promote --> Merged["Links new HR ID + moves all past tickets + keeps NE-0001 as history"]
```

---

## 5. Fixing Missing Emails & Unlinked Old Logs

```mermaid
flowchart TD
    Banner["Yellow Attention Banner on Dashboard / Team"] --> Action{"Choose fix"}

    Action -->|"Complete Missing Emails"| Drawer["Filter Employees or NE -> Type blank email -> Save"]
    Drawer --> Ready["Person can now match on /report and receive emails"]

    Action -->|"Review Unlinked Logs"| Logs["Job Logs -> Toggle Unlinked Only -> Click Link"]
    Logs --> MatchTech["Pick matching Employee or NE profile"]
    MatchTech --> Batch{"Link all identical entries too?"}
    Batch -->|"Yes"| AllLinked["All matching name + company + terminal + dept logs linked"]
    Batch -->|"No"| OneLinked["Selected log linked"]
```

---

## 6. Two-Person Staff Account Approval

```mermaid
flowchart LR
    Admin["Admin submits New Staff or Deactivate request"] --> Pending["Pending Approval"]
    Pending --> Sup["Supervisor reviews in Team -> Approvals"]
    Sup -->|"Approve New Account"| Created["Account created + one-time password shown"]
    Sup -->|"Approve Deactivate"| Disabled["Account disabled & signed out immediately"]
    Sup -->|"Reject"| Rejected["Proposal closed with reason"]
```

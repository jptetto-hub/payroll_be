# Salary Structure and Product Feature Policy

## Salary structure modes

Each company chooses one policy:

- `DISABLED`: employees use the existing standard salary calculation only. Structure assignment is rejected.
- `OPTIONAL`: structured and non-structured employees can exist together.
- `REQUIRED`: every employee must have an active structure before salary calculation or payroll generation.

The employee stores a reference to one structure. A structure has reusable rows and sub-rows. A structure with active employee assignments cannot be deactivated; employees must be reassigned first. Historical payroll snapshots remain preserved after later structure changes.

## Component model

Every component defines:

- unique code and display name;
- optional parent row;
- type: earning, deduction, employer contribution, or information;
- calculation: fixed value or percentage of employee base salary;
- display order;
- taxable flag;
- whether it affects gross and/or net presentation.

Parent rows are organizational. Cycles, missing parents, duplicate codes, negative values, and percentages above 100 are rejected.

## Payroll behavior

The existing salary history remains the authoritative base salary timeline. During preview, each salary segment receives a salary-structure snapshot containing the structure identity, component configuration, configured amount, and prorated amount. The snapshot makes later auditing independent of future structure edits.

This foundation intentionally does not silently change existing net-pay rules. Before structured deductions start affecting final salary, each component type must be mapped to accounting, tax, proration, rounding, payslip, ledger, and statutory rules and covered by regression tests. Until then the structure is a governed breakdown snapshot around the current salary engine.

## Advance module toggle

When `advancesEnabled` is false:

- Advance navigation and routes are unavailable;
- advance action permissions are removed from effective permission results;
- salary preview and payroll do not load or deduct advance balances;
- historical data remains stored and is visible again if the feature is re-enabled;
- backups still contain the historical advance tables.

Disabling is reversible and is not a data-deletion operation.

## Attendance mode

`MANUAL` is the only visible mode by default. Biometric controls stay hidden
until a vendor enables a tested device adapter and punch-reconciliation flow.

The biometric phase must add an adapter boundary rather than write punch data directly into approved attendance. The expected flow is:

```text
Device punch -> signed ingestion -> normalized punch event -> matching rules
-> attendance draft/anomaly -> manager review where required -> approved attendance
```

Required future controls include device identity, replay protection, idempotency key, organization-timezone conversion, overnight-shift handling, unmatched-punch review, employee-device mapping, source audit fields, and reprocessing without duplicate attendance.

## Change control

- Changing salary-structure mode is audited.
- `REQUIRED` should be enabled only after every active employee has an assignment.
- Structure edits apply to future previews; generated payroll keeps its snapshot.
- A structure is deactivated only after all current employees are reassigned; it is never hard-deleted from normal product workflows.
- Advance disablement should be scheduled outside payroll processing and followed by a preview comparison.
- Attendance mode changes require vendor release approval until biometric ingestion is implemented.

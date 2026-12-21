# VyaparFlow GST — Indian Invoice, Billing, POS & GST Compliance Suite

**VyaparFlow GST** is a full-stack Indian Invoice, Billing, Inventory, POS, and GST Accounting web application built with React, TypeScript, Tailwind CSS, Express, Drizzle ORM, Cloud SQL (PostgreSQL), and Firebase Authentication.

---

## Core Capabilities

- **GST Engine & Compliance (`src/shared/gst.ts`)**:
  - 15-character GSTIN validation (regex + Mod-36 checksum verification) and automatic state code/PAN detection.
  - Place of Supply rules: Intra-state (`CGST + SGST`), Union Territory (`CGST + UTGST`), Inter-state (`IGST`), SEZ, Export (with/without LUT), Deemed Export, Reverse Charge (RCM), and Composition Scheme (Bill of Supply).
  - Item-level & bill-level discounts, inclusive/exclusive GST modes, Cess, TDS/TCS, INR amount in words, FY sequential numbering (`SP/25-26/001`, max 16 chars), and immutable finalised invoices.
  - IRP E-Invoicing (IRN + Signed QR, 24-hour cancellation window) & E-Way Bill generation.
  - GSTR-1 JSON export (B2B, B2C, CDNR, Exports, HSN summary), GSTR-3B summary, GSTR-2B ITC reconciliation, CSV, Excel, and Tally XML export.
- **18 Business Modules**:
  - Dashboard, Customers & Vendors (Ledger & Statements), Items & Barcodes, Estimates/Quotes & Proforma, Invoices (5 Print/PDF templates + Live Preview), Recurring Invoices, Payments & Split UPI/Card/Cash + Payment Links, Credit/Debit Notes, Purchases (PO/Bill/Challan), Multi-Warehouse Inventory & Low-Stock Alerts, Expenses, Time Tracking & Billable Hours, Offline-first POS Billing (`58mm`/`80mm` thermal & A4/A5), Public Online Storefront, Customer Self-Service Portal, Email Center & Auto-Reminders (`-3d`, `0d`, `+1d`, `+7d`, `+15d` with IST quiet hours `21:00–08:00` and exponential retry backoff), Bulk CSV Import/Backup, and Multi-Branch/Multi-Business RBAC (`Admin`, `Accountant`, `Sales`, `Staff`, `Viewer`) + Audit Log.
- **PWA & Offline POS**:
  - Installable Progressive Web App (`vite-plugin-pwa`) with IndexedDB offline queue (`idb`) that auto-syncs POS bills when connectivity returns.

---

## Setup & Running Locally

### 1. Environment Variables
Copy `.env.example` or configure the following secrets in your environment:
- `DATABASE_URL` or Cloud SQL connection (`PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `INSTANCE_CONNECTION_NAME` — provisioned automatically in AI Studio Cloud SQL).
- `APP_URL`: Public URL of the app (used for email open-tracking pixels and share links).
- **Optional Live Email Adapters** (falls back to built-in interactive Sandbox if omitted):
  - `RESEND_API_KEY` or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- **Optional Live Payment / GST IRP Adapters** (falls back to built-in Sandbox Simulator if omitted):
  - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
  - `IRP_CLIENT_ID`, `IRP_CLIENT_SECRET`

> **Queue Architecture Note**: Background reminder jobs (`-3d / 0d / +1d / +7d / +15d`), IST quiet hours (`21:00–08:00`), and exponential retry backoff run persistently against the PostgreSQL `email_jobs` table (`src/server/mailer.ts`), requiring no external Redis daemon while preserving full BullMQ-style job lifecycle tracking.

### 2. Install Dependencies
```bash
npm install
```

### 3. Push Database Schema (PostgreSQL / Drizzle)
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### 4. Run Development Server (Express + Vite on Port 3000)
```bash
npm run dev
```

### 5. Build & Run Production
```bash
npm run build
npm start
```

### 6. Run Unit Tests & Type Checking
```bash
npm test      # Runs GST calculation, GSTIN checksum, Place of Supply, and reminder scheduler tests
npm run lint  # Runs TypeScript type checking (tsc --noEmit)
```

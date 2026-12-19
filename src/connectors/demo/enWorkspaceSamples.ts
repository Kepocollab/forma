/** Realistic English demo Workspace fixtures (reserved example.com/org domains, zero personal data). */
import type { DemoMail } from "./mailbox";

export const EN_DEMO_MAILBOX: readonly DemoMail[] = [
  {
    id: "m01", folder: "inbox", unread: true, starred: true,
    from: "Lumen Studio", fromEmail: "billing@lumen.example.com",
    subject: "Invoice #2026-1142 — due December 20",
    date: "2026-12-13T09:12:00", attachment: "Invoice-2026-1142.pdf",
    body: "Hi Alex,\nPlease find attached invoice #2026-1142 for the marketing site redesign: $2,400 net ($2,880 total). Due December 20, 2026, ref LUMEN-1142.\nThe 30% deposit was settled on Nov 2, leaving $2,016 remaining.\nBest,\nMaya — Lumen Studio",
  },
  {
    id: "m02", folder: "inbox", unread: true,
    from: "Solenne Air", fromEmail: "bookings@solenne.example.com",
    subject: "Your flight NYC → Lisbon on Dec 27 is confirmed",
    date: "2026-12-12T18:40:00", attachment: "Boarding-Pass-SA4821.pdf",
    body: "Booking K7Q2PL confirmed.\nFlight SA4821 — Sunday, Dec 27, 2026, departing 07:15, arriving Lisbon 19:20.\nReturn SA4826 — Saturday, Jan 2, 2027. Cabin bag 10 kg included.\nOnline check-in opens 48 hours before departure.",
  },
  {
    id: "m03", folder: "inbox", unread: true, starred: true,
    from: "Sofia Fox", fromEmail: "sofia.fox@nordis.example.org",
    subject: "Final interview — Wednesday Dec 16, 2:00 PM",
    date: "2026-12-10T16:25:00",
    body: "Hi Alex,\nWe would love to meet you for the final Product Designer interview on Wednesday, Dec 16 at 2:00 PM (90 min, including a 30-min case study).\nHybrid: 2 remote days per week. Please confirm by Friday.\nSofia Fox — Talent, Nordis",
  },
  {
    id: "m04", folder: "inbox",
    from: "Horizon Bank", fromEmail: "alerts@horizon-bank.example.com",
    subject: "Alert: checking balance below $500",
    date: "2026-12-11T07:03:00",
    body: "Your checking account ****4471 balance is $412.60 as of Dec 11, 2026.\nUpcoming debits this week: rent $950 (Dec 15), home insurance $21.40 (Dec 16).",
  },
  {
    id: "m05", folder: "inbox",
    from: "Harbor Realty", fromEmail: "leasing@harbor.example.com",
    subject: "Lease renewal — updated 2027 rate",
    date: "2026-12-09T11:50:00", attachment: "Lease-Renewal-2027.pdf",
    body: "Your lease ends Jan 31, 2027. The renewal adjusts rent from $950 to $1,010/mo including utilities.\nPlease return the signed addendum before Jan 10, 2027.",
  },
  {
    id: "m06", folder: "inbox",
    from: "Leo (roommate)", fromEmail: "leo.b@example.org",
    subject: "Groceries + internet bill",
    date: "2026-12-08T21:14:00",
    body: "Hey! I covered December internet ($39.99) and Saturday groceries ($86.20). Your half is $63.10 whenever you get a chance.",
  },
  {
    id: "m07", folder: "archive",
    from: "Pixelle Studio", fromEmail: "payroll@pixelle.example.com",
    subject: "Pay stub — November 2026",
    date: "2026-11-30T17:30:00", attachment: "Paystub-2026-11.pdf",
    body: "Your November pay stub is ready. Net pay: $2,684.12 paid Nov 30. Remaining PTO: 9 days.",
  },
  {
    id: "m08", folder: "trash",
    from: "Active Club+", fromEmail: "billing@activeclub.example.com",
    subject: "Annual membership renews Jan 1",
    date: "2026-12-03T08:30:00",
    body: "Your annual plan ($420/yr) renews automatically on Jan 1, 2027. Cancel by Dec 20 in your account settings.",
  },
  {
    id: "m09", folder: "spam",
    from: "Parcel Desk", fromEmail: "tracking@parcel-hold.example.net",
    subject: "Parcel held — $1.99 customs fee",
    date: "2026-12-12T03:41:00",
    body: "Your package cannot be delivered. Pay $1.99 customs fee. (Typical phishing demo sample.)",
  },
];

export const EN_DRIVE_FILES = [
  { name: "Budget 2027.gsheet", folder: "Finance", edited: "2026-12-12", text: "Net income $2,684/mo. Rent $950 -> $1,010 in Feb 2027. Savings goal: $400/mo. Lisbon trip: $620." },
  { name: "Portfolio — Case Studies.gdoc", folder: "Applications", edited: "2026-12-11", text: "Three case studies: Lumen Studio redesign (+38% inquiries), rideshare app (12 user tests), Pixelle design system (48 components)." },
  { name: "Alex Martin Resume 2026.pdf", folder: "Applications", edited: "2026-11-28", text: "Product Designer, 6 years experience. Prototyping, user research, design systems." },
  { name: "Moving Checklist.gdoc", folder: "Home", edited: "2026-10-03", text: "Decide on lease renewal before Jan 10. Compare 3 apartments. Notice period: 30 days." },
] as const;

export const EN_CALENDAR_EVENTS = [
  { id: "cal-en-1", day: "2026-12-15", start: 570, dur: 30, title: "Pixelle team stand-up", meta: "Video · Pixelle", note: "Daily stand-up with the Pixelle team.", ink: "cal" as const, visio: true },
  { id: "cal-en-2", day: "2026-12-15", start: 1140, dur: 90, title: "Climbing with Camille", meta: "East Block Gym", note: "Bouldering session at East Block Gym.", ink: "forest" as const, visio: false },
  { id: "cal-en-3", day: "2026-12-16", start: 840, dur: 90, title: "Final interview · Nordis", meta: "12 Lilas Ave, Floor 3", note: "Product Designer final interview & case study.", ink: "drive" as const, visio: false },
  { id: "cal-en-4", day: "2026-12-17", start: 750, dur: 60, title: "Lunch with Maya (Lumen)", meta: "Oberkampf Cafe", note: "Catch-up on the redesigned site launch.", ink: "forest" as const, visio: false },
  { id: "cal-en-5", day: "2026-12-18", start: 600, dur: 60, title: "Sprint review", meta: "Horizon Room", note: "Demo completed milestones and plan next week.", ink: "drive" as const, visio: false },
  { id: "cal-en-6", day: "2026-12-19", start: 1080, dur: 45, title: "Reminder: cancel Active Club+", meta: "Before Dec 20", note: "Avoid automatic annual renewal.", ink: "gmail" as const, visio: false },
] as const;

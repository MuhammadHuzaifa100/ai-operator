// Content of the three sample PDF documents. scripts/make-samples.ts turns these into real PDFs in /samples.
// Lines starting with "## " are section headings; lines starting with "- " are bullets.

export type PdfSample = {
  file: string;
  title: string;
  subtitle?: string;
  pages: { lines: string[] }[];
};

export const MAIN_SAMPLES: PdfSample[] = [
  {
    file: 'resume.pdf',
    title: 'AYESHA KHAN',
    subtitle: 'Data Analyst — Operations & Reporting · Lahore, Pakistan',
    pages: [
      {
        lines: [
          '## CONTACT',
          'ayesha.khan@example.com | +92 300 1234567 | linkedin.com/in/ayeshakhan',
          '12-B Gulberg III, Lahore, Pakistan',
          '',
          '## PROFILE',
          'Data analyst with 7 years of experience turning operational data into decisions for',
          'logistics and retail teams. Strong in SQL, Python and dashboard design.',
          '',
          '## EXPERIENCE',
          'Senior Data Analyst — Northwind Logistics (Mar 2022 – Present)',
          '- Built the on-time delivery dashboard used by 40+ staff across 4 regional depots.',
          '- Cut weekly reporting time from 2 days to 3 hours by automating SQL pipelines.',
          '- Led a demand forecasting project that reduced empty truck runs by 11%.',
          '',
          'Data Analyst — Kitab Retail Group (Jan 2019 – Feb 2022)',
          '- Owned sales and inventory reporting for 62 stores.',
          '- Built a Python tool that flags slow-moving stock; saved an estimated $140,000 in the first year.',
          '- Trained 15 store managers on reading weekly dashboards.',
        ],
      },
      {
        lines: [
          '## EDUCATION',
          'BSc Statistics — University of the Punjab, Lahore (2014 – 2018)',
          'GPA: 3.6 / 4.0. Final-year project: forecasting textbook demand for a campus bookstore.',
          '',
          '## SKILLS',
          'SQL, Python, PostgreSQL, Power BI, Excel (advanced), dbt, Airflow, statistics, dashboard design',
          '',
          '## CERTIFICATIONS',
          '- Google Advanced Data Analytics Certificate (2021)',
          '- Microsoft Certified: Power BI Data Analyst Associate, PL-300 (2023)',
          '- dbt Fundamentals (2022)',
          '',
          '## LANGUAGES',
          'English (fluent), Urdu (native)',
          '',
          '## REFERENCES',
          'Available on request.',
        ],
      },
    ],
  },
  {
    file: 'q3-ops-report.pdf',
    title: 'NORTHWIND LOGISTICS',
    subtitle: 'Q3 2025 Operations Report · Prepared by the Operations Analytics team · 14 October 2025',
    pages: [
      {
        lines: [
          '## EXECUTIVE SUMMARY',
          'On-time delivery reached 94.2% in Q3 2025, up from 91.5% in Q2.',
          'Cost per shipment fell to $18.40 in Q3 2025, from $19.15 in Q2.',
          'The Lahore depot recorded the highest damage rate at 1.4%.',
          'Customer complaints dropped 22% to 318 cases, compared with 408 cases in Q2.',
          'The board approved a new routing system on 9 October 2025 for rollout in January 2026.',
          '',
          '## SCOPE',
          'This report covers all four regional depots in Punjab, Sindh, Khyber Pakhtunkhwa',
          'and Balochistan. Figures are for July, August and September 2025.',
        ],
      },
      {
        lines: [
          '## KEY METRICS — Q3 2025',
          '- On-time delivery: 94.2%',
          '- Cost per shipment: $18.40',
          '- Damage rate: 0.8%',
          '- Fleet utilization: 78%',
          '- Total shipments: 412,600',
          '- Average delivery time: 2.3 days',
          '- Fuel cost per km: $0.34',
          '',
          '## REGIONAL RESULTS',
          '- Punjab: 95.8% on-time, 0.5% damage.',
          '- Sindh: 93.1% on-time, 0.9% damage.',
          '- Khyber Pakhtunkhwa: 92.4% on-time, 1.1% damage.',
          '- Balochistan: 91.0% on-time, 0.6% damage.',
          'The Lahore depot recorded a 1.4% damage rate, the highest of any depot.',
        ],
      },
      {
        lines: [
          '## INCIDENTS AND ACTIONS',
          '- 14 September 2025: a warehouse scanner outage at the Karachi hub delayed 3,200',
          '  parcels by up to 6 hours.',
          '- 2 August 2025: a fuel supplier change at the Faisalabad depot added $0.03 per km',
          '  for three weeks.',
          'Corrective actions: backup scanners at every hub, and a second fuel supplier contract.',
          '',
          '## OUTLOOK',
          'Q4 target: on-time delivery of 96.0% and cost per shipment below $18.00.',
          'The routing system pilot at the Multan depot starts on 10 November 2025 and reports in February 2026.',
        ],
      },
    ],
  },
  {
    file: 'invoice-2048.pdf',
    title: 'BRIGHTLINE OFFICE SUPPLIES',
    subtitle: 'Invoice INV-2048 · Issue date: 14 September 2025 · Due date: 14 October 2025',
    pages: [
      {
        lines: [
          'Bill to: Northwind Logistics, 12 Mall Road, Lahore',
          'Payment terms: Net 30 days',
          'Currency: USD',
          '',
          '## ITEMS',
          '- Ergonomic office chair (model EC-200) | qty 12 | unit price $185.00 | amount $2,220.00',
          '- Standing desk (model SD-140) | qty 4 | unit price $420.00 | amount $1,680.00',
          '- Desk lamp LED (model DL-05) | qty 20 | unit price $19.00 | amount $380.00',
          '',
          '## TOTALS',
          'Subtotal: $4,280.00',
          'Tax (8%): $342.40',
          'Total due: $4,622.40',
          '',
          'Late payments are subject to a 1.5% monthly charge. Questions: billing@brightline.example.com',
        ],
      },
    ],
  },
];

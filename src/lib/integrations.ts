export interface IntegrationDefinition {
  name: string;
  purpose: string;
  source: string;
  licenseOrTerms: string;
  launchUse: string;
}

export const integrationCatalog: IntegrationDefinition[] = [
  {
    name: "BLS OEWS API",
    purpose: "Occupation wage and employment data by national, state, metro, and nonmetro areas.",
    source: "https://api.bls.gov/oes/",
    licenseOrTerms: "Public government data, but API terms and attribution should be reviewed.",
    launchUse: "Power salary range and regional demand widgets.",
  },
  {
    name: "O*NET Web Services",
    purpose: "Skills, tasks, technology skills, occupations, and job zones.",
    source: "https://services.onetcenter.org/reference/online/occupation",
    licenseOrTerms: "Requires review of O*NET terms and attribution requirements.",
    launchUse: "Normalize skills and connect resumes to occupation models.",
  },
  {
    name: "CareerOneStop",
    purpose: "American Job Centers, WIOA training, and occupation labor-market information.",
    source: "https://www.careeronestop.org/Developers/WebAPI/",
    licenseOrTerms: "API access and usage terms require account and review.",
    launchUse: "Map local workforce resources and training options.",
  },
  {
    name: "PostGIS",
    purpose: "Geospatial storage and radius search.",
    source: "https://postgis.net/",
    licenseOrTerms: "GPL-compatible open-source extension in the PostgreSQL ecosystem; review deployment obligations.",
    launchUse: "Find jobs, events, workforce centers, and training near a candidate.",
  },
  {
    name: "pgvector",
    purpose: "Vector similarity search inside PostgreSQL.",
    source: "https://github.com/pgvector/pgvector",
    licenseOrTerms: "PostgreSQL-style permissive license.",
    launchUse: "Resume-to-job semantic matching.",
  },
  {
    name: "Apache Tika",
    purpose: "Text extraction from resumes and documents.",
    source: "https://tika.apache.org/",
    licenseOrTerms: "Apache 2.0.",
    launchUse: "Extract resume text before skill parsing.",
  },
  {
    name: "Stripe",
    purpose: "Payments, invoices, and payment plans.",
    source: "https://stripe.com/",
    licenseOrTerms: "Commercial API terms.",
    launchUse: "Collect candidate service payments and employer placement invoices.",
  },
];

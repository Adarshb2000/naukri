// One skill per line: canonical name, then aliases, separated by "|".
// A leading "=" makes that spelling case-sensitive, for names that are also
// ordinary English words ("Excel", "Spark", "Swift").
const HARD = `
Java
JavaScript|JS|ES6
TypeScript
Python
C++
C#
Golang
Ruby
Ruby on Rails|=Rails
PHP
=Rust
=Swift
Kotlin
=Scala
Perl
MATLAB
Bash|Shell scripting
SQL
NoSQL
HTML|HTML5
CSS|CSS3
Sass|SCSS
=React|React.js|ReactJS
React Native
Angular|AngularJS
Vue.js|VueJS|=Vue
Next.js|NextJS
Node.js|NodeJS|=Node
Express.js|ExpressJS
Django
=Flask
FastAPI
Spring Boot|SpringBoot
=Spring|Spring Framework|Spring MVC
Hibernate|JPA
.NET|.NET Core|ASP.NET
Laravel
GraphQL
gRPC
REST API|RESTful API|RESTful|=REST|RESTful web services
WebSocket
Microservices|Microservice architecture|Micro-services
Distributed Systems|Distributed system
Event-Driven Architecture|Event-driven
System Design
Object-Oriented Programming|=OOP|Object oriented design|=OOD
Design Patterns
Data Structures|=DSA
Algorithms
Concurrency|Multithreading|Multi-threading
High Availability
Scalability
PostgreSQL|Postgres
MySQL
SQL Server|MSSQL
=Oracle|Oracle DB|PL/SQL
MongoDB
DynamoDB
Cassandra
Redis
Elasticsearch|Elastic Search
OpenSearch
Snowflake
BigQuery
Redshift
Databricks
Kafka|Apache Kafka
RabbitMQ
Temporal
ActiveMQ
Amazon SQS|AWS SQS|SQS
Amazon SNS|AWS SNS|SNS
AWS|Amazon Web Services
AWS Lambda|=Lambda
AWS Step Functions|Step Functions
Amazon S3|AWS S3|S3
Amazon EC2|AWS EC2|EC2
Amazon ECS|AWS ECS|ECS
Amazon EKS|AWS EKS|EKS
CloudFormation
Azure|Microsoft Azure
GCP|Google Cloud|Google Cloud Platform
Docker
Kubernetes|K8s
Terraform
Ansible
Helm
Jenkins
GitHub Actions
CI/CD|CICD|Continuous Integration|Continuous Delivery
Git
Linux|Unix
DevOps
Observability
Prometheus
Grafana
Datadog
Splunk
New Relic
Maven
Gradle
JUnit
Mockito
Selenium
Cypress
Playwright
Unit Testing|Unit test
Integration Testing|Integration test
Test Automation|Automated testing
Test-Driven Development|=TDD
OAuth|OAuth2
RBAC|Role-Based Access Control
Machine Learning|=ML
Deep Learning
NLP|Natural Language Processing
Computer Vision
LLM|Large Language Model
Generative AI|GenAI|Gen AI
RAG|Retrieval-Augmented Generation
Prompt Engineering
AI Agents|Multi-agent|Agentic
LangChain
TensorFlow
PyTorch
scikit-learn|sklearn
Pandas
NumPy
Apache Spark|=Spark|PySpark
Hadoop
Airflow|Apache Airflow
dbt
ETL|ELT|Data pipeline
Data Warehousing|Data warehouse
Data Modeling|Data modelling
Data Analysis|Data analytics
Data Visualization|Data visualisation
Statistics|Statistical analysis
A/B Testing|AB testing|A/B test
Tableau
Power BI|PowerBI
Looker
=Excel|Microsoft Excel|MS Excel
Google Sheets
PowerPoint
iOS
Android
Flutter
Agile
Scrum
Kanban
Jira
Confluence
Project Management
Program Management
PMP
Product Management
Product Strategy
Roadmapping|Product roadmap
User Research
Figma
Sketch App
Adobe Photoshop|Photoshop
Adobe Illustrator
InDesign
UX Design|User Experience|UX
UI Design|User Interface|UI
Wireframing|Wireframe
Prototyping
Design System
SEO|Search Engine Optimization
SEM|Search Engine Marketing
Google Analytics
Google Ads|AdWords
Content Marketing
Email Marketing
Social Media Marketing|Social media management
Copywriting
Brand Management
Market Research
Lead Generation
HubSpot
Salesforce
CRM|Customer Relationship Management
Account Management
Business Development
Sales Forecasting
Negotiation
Financial Modeling|Financial modelling
Financial Analysis
Financial Reporting
Forecasting
Budgeting|Budget management
Accounting
Bookkeeping
Accounts Payable
Accounts Receivable
Reconciliation
Auditing|Internal audit
GAAP
IFRS
Taxation|Tax preparation
QuickBooks
SAP
NetSuite
Risk Management
Compliance|Regulatory compliance
HIPAA
GDPR
KYC
Recruiting|Talent acquisition
Onboarding
Payroll
Employee Relations
Performance Management
HRIS
Workday
Supply Chain|Supply chain management
Logistics
Procurement
Inventory Management
Lean|Lean manufacturing
Six Sigma
Quality Assurance|=QA
AutoCAD
SolidWorks
Patient Care
Electronic Health Records|=EHR|=EMR
CPR
Triage
Medical Coding|=CPT|ICD-10
Curriculum Development|Curriculum design
Lesson Planning
Classroom Management
Customer Service|Customer support
Technical Writing
`;

const SOFT = `
Communication|Communicate|Communicator
Leadership|Led|Leading
Collaboration|Collaborate|Collaborated|Collaborative|Cross-functional
Problem Solving|Problem-solver|Solve problems
Ownership|Owned
Mentoring|Mentor|Mentored|Mentorship|Coaching
Stakeholder Management|Stakeholder
Time Management|Prioritization|Prioritisation
Adaptability|Adaptable
Analytical Thinking|Analytical|Critical thinking
Teamwork|Team player
Attention to Detail|Detail-oriented
Creativity|Creative
Decision Making|Decision-making
`;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");

function compileAlias(raw) {
  const cs = raw.startsWith("=");
  const alias = cs ? raw.slice(1) : raw;
  const body = esc(alias).replace(/[\s-]+/g, "[\\s-]+");
  const plural = /[a-z]$/i.test(alias) && !/s$/i.test(alias) ? "s?" : "";
  return {
    alias,
    re: new RegExp(`(?<![A-Za-z0-9+#.])${body}${plural}(?![A-Za-z0-9+#])`, cs ? "g" : "gi"),
  };
}

const compile = (src) =>
  src.trim().split("\n").map((line) => {
    const parts = line.split("|");
    return { name: parts[0].replace(/^=/, ""), aliases: parts.map(compileAlias) };
  });

export const HARD_SKILLS = compile(HARD);
export const SOFT_SKILLS = compile(SOFT);

// "Go", "C" and "R" are skills only when they sit in a list or name a language.
const listed = (w) =>
  new RegExp(`(?<=(?:[,/(|:•]|\\bor|\\band)\\s*)${w}(?=\\s*(?:[,/)|;.]|$|\\n|or\\b|and\\b))|(?<![\\w.])${w}(?=\\s*[,/]\\s*[A-Z]|\\s+(?:programming|language|developer|engineer))`, "g");
HARD_SKILLS.find((s) => s.name === "Golang").aliases.push({ alias: "Go", re: listed("Go") });
// "Onboarding" is an HR skill; "merchant onboarding" or "user onboarding" is a product feature.
for (const a of HARD_SKILLS.find((s) => s.name === "Onboarding").aliases)
  a.re = new RegExp(`(?<!\\b(?:merchant|customer|user|client|seller|vendor|partner|developer|account)s?[\\s-]+)${a.re.source}`, a.re.flags);
HARD_SKILLS.push({ name: "C", aliases: [{ alias: "C", re: listed("C") }] });
HARD_SKILLS.push({ name: "R", aliases: [{ alias: "R", re: listed("R") }] });

/**
 * Every skill mention in the text. With longestOnly, "Spring Boot" counts as
 * Spring Boot and not also as Spring.
 */
export function findSkills(text, list = HARD_SKILLS, { longestOnly = false } = {}) {
  const hits = [];
  for (const skill of list)
    for (const { alias, re } of skill.aliases)
      for (const m of text.matchAll(re))
        hits.push({ name: skill.name, alias, text: m[0], start: m.index, end: m.index + m[0].length });
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept = [];
  for (const h of hits) {
    const clash = kept.some((k) => h.start < k.end && k.start < h.end && (longestOnly || k.name === h.name));
    if (!clash) kept.push(h);
  }
  return kept.sort((a, b) => a.start - b.start);
}

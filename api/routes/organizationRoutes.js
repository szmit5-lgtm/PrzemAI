"use strict";

const express = require("express");
const prisma = require("../../lib/prisma");
const verifyToken = require("../middleware/verifyToken");
const {OrganizationService,OrganizationError}=require("../services/OrganizationService");
const service=new OrganizationService();
const {OrganizationFinanceService,ksefDocPredicate}=require("../services/OrganizationFinanceService");
const financeService=new OrganizationFinanceService();
const {OrganizationInvestmentFinanceService}=require("../services/OrganizationInvestmentFinanceService");
const investmentFinance=new OrganizationInvestmentFinanceService();
const { OrganizationInvestmentService } = require("../services/OrganizationInvestmentService");
const investmentService = new OrganizationInvestmentService();
const {OrganizationBankAccessService}=require("../services/OrganizationBankAccessService");
const bankAccess=new OrganizationBankAccessService();
const {OrganizationBankMonthlyService}=require("../services/OrganizationBankMonthlyService");
const bankMonthly=new OrganizationBankMonthlyService();
const {OrganizationBankKsefMatchService}=require("../services/OrganizationBankKsefMatchService");
const {OrganizationSettlementService}=require("../services/OrganizationSettlementService");
const settlements=new OrganizationSettlementService();
const bankKsefMatches=new OrganizationBankKsefMatchService();

const router = express.Router();
// Private company documents (always check active membership before upload).
const organizationDocumentRoutes = require("./organizationDocumentRoutes");
router.use("/:id/documents", verifyToken, organizationDocumentRoutes);
// Owner-uploaded bank files: saved to the correct company without asking for statement fields.
const organizationBankFileRoutes=require("./organizationBankFileRoutes");
router.use("/:id/bank/files", verifyToken, organizationBankFileRoutes);

router.get("/:id/bank/summary", verifyToken, async (req,res)=>{
 try{
  const membership=await prisma.organizationMembership.findFirst({
   where:{userId:req.user.id,organizationId:req.params.id,status:"ACTIVE",
    organization:{status:"ACTIVE"}},
   select:{role:true,financeAccess:true}
  });
  if(!membership)return res.status(403).json({success:false,error:"Brak dostępu do firmy."});
  if(membership.role!=="OWNER"&&!membership.financeAccess)
   return res.status(403).json({success:false,error:"Nie masz dostępu do finansów tej firmy."});
  const accounts=await prisma.bankAccount.findMany({
   where:{organizationId:req.params.id},
   select:{id:true,label:true,accountType:true,currency:true,iban:true,
    statements:{where:{closingBalance:{not:null}},
     orderBy:[{periodEnd:"desc"},{importedAt:"desc"}],take:1,
     select:{closingBalance:true,periodEnd:true,statementNumber:true}}}
  });
  return res.json({success:true,data:{accounts:accounts.map(a=>({
   id:a.id,label:a.label,accountType:a.accountType,currency:a.currency,
   ibanSuffix:a.iban.slice(-4),
   balance:a.statements[0]?.closingBalance?.toString()??null,
   balanceDate:a.statements[0]?.periodEnd??null,
   statementNumber:a.statements[0]?.statementNumber??null
  }))}});
 }catch(error){
  const code=error instanceof OrganizationError?error.status||403:500;
  return res.status(code).json({success:false,error:code===500?"Nie udało się pobrać sald.":error.message});
 }
});


// Company records are created only by authenticated users. This does not
// grant access to another user's tasks, invoices, KSeF or bank connections.
router.get("/", verifyToken, async (req, res) => {
  try {
    const memberships = await prisma.organizationMembership.findMany({
      where: { userId: req.user.id, status: "ACTIVE" },
      include: { organization: { include: { domains: { select: {
        hostname: true, verifiedAt: true, isPrimary: true
      } } } } },
      orderBy: { createdAt: "asc" }
    });
    res.json({ success: true, data: memberships.map(({ role, organization }) => ({ role, ...organization })) });
  } catch {
    res.status(500).json({ success: false, error: "Nie udało się pobrać kont firmowych." });
  }
});


const { hashPassword } = require("../../lib/hash");

// Registration is gated by the same server setting as individual signup.
// The new owner, company and membership are written in one transaction.
router.post("/register", async (req, res) => {
  if (process.env.ALLOW_PUBLIC_REGISTRATION === "false") {
    return res.status(403).json({ success: false, error: "Rejestracja jest obecnie wyłączona." });
  }
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.password;
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const slug = typeof req.body?.slug === "string" ? req.body.slug.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      typeof password !== "string" || password.length < 8 || password.length > 1024 ||
      name.length < 2 || name.length > 120 ||
      !/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(slug)) {
    return res.status(400).json({ success: false, error: "Sprawdź nazwę firmy, identyfikator, e-mail i hasło (min. 8 znaków)." });
  }
  try {
    const passwordHash = await hashPassword(password);
    const result = await prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: { email, password: passwordHash, role: "user" },
        select: { id: true, email: true, role: true }
      });
      const organization = await tx.organization.create({
        data: { name, slug, displayName: name, memberships: {
          create: { userId: user.id, role: "OWNER" }
        } },
        select: { id: true, name: true, slug: true }
      });
      return { user, organization };
    });
    return res.status(201).json({ success: true, ...result });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({ success: false, error: "Ten adres e-mail lub identyfikator firmy jest już zajęty." });
    }
    return res.status(500).json({ success: false, error: "Nie udało się utworzyć konta firmowego." });
  }
});


// All company endpoints validate the logged-in user's membership in the service.
// An organization ID or browser-selected company is never a security credential.
const handler=fn=>async(req,res)=>{
  try{
    const data=await fn(req);
    res.json({success:true,data});
  }catch(error){
    if(error?.code==="P2002")return res.status(409).json({
      success:false,error:"Ten adres domeny lub identyfikator jest już zajęty."
    });
    const status=error instanceof OrganizationError ? error.status : 500;
    res.status(status).json({success:false,error:status===500
      ?"Nie udało się wykonać operacji firmowej.":error.message});
  }
};
router.get("/:id/bank/activity/:year/:month",verifyToken,
 handler(async req=>{
  const organizationId=req.params.id;
  const result=await bankMonthly.activity(req.user.id,organizationId,req.params.year,req.params.month,req.query);
  const ids=result.items.filter(row=>row.reviewStatus==="INVOICE_CONFIRMED").map(row=>row.id);
  if(!ids.length)return result;
  let link;
  try{link=await financeService.accessible(req.user.id,organizationId);}
  catch(error){
   if(error instanceof OrganizationError&&[403,404].includes(error.status))return result;
   throw error;
  }
  const payments=await prisma.invoicePayment.findMany({
   where:{organizationId,bankTransactionId:{in:ids},invoice:ksefDocPredicate(link.ownerUserId,link.nip)},
   select:{bankTransactionId:true,invoice:{select:{invoiceNumber:true,issueDate:true,netAmount:true,grossAmount:true,vatAmount:true,currency:true}}}
  });
  const invoices=new Map(payments.map(row=>[row.bankTransactionId,row.invoice]));
  return {...result,items:result.items.map(row=>invoices.has(row.id)?{...row,invoice:invoices.get(row.id)}:row)};
 }));
router.get("/:id/finance/settlements/:year",verifyToken,
 handler(req=>settlements.report(req.user.id,req.params.id,req.params.year)));
router.post("/:id/finance/settlements/:invoiceId/payments",verifyToken,
 handler(req=>settlements.confirm(req.user.id,req.params.id,req.params.invoiceId,req.body?.transactionId)));
router.delete("/:id/finance/settlements/payments/:transactionId",verifyToken,
 handler(req=>settlements.undo(req.user.id,req.params.id,req.params.transactionId)));
router.post("/:id/finance/settlements/:invoiceId/corrections",verifyToken,
 handler(req=>settlements.applyCorrection(req.user.id,req.params.id,req.params.invoiceId,req.body?.correctionId)));
router.delete("/:id/finance/settlements/corrections/:correctionId",verifyToken,
 handler(req=>settlements.undoCorrection(req.user.id,req.params.id,req.params.correctionId)));
router.get("/:id/bank/monthly/:year",verifyToken,
 handler(req=>bankMonthly.report(req.user.id,req.params.id,req.params.year)));
router.get("/invitations",verifyToken,handler(req=>service.pendingInvites(req.user.id)));
router.post("/:id/invitations/accept",verifyToken,
  handler(req=>service.acceptInvite(req.user.id,req.params.id)));
router.get("/invoice-dashboard/:year",verifyToken,handler(req=>
  financeService.dashboardInvoices(req.user.id,req.params.year,req.query.organizationId)));
router.get("/:id/finance/status",verifyToken,
  handler(req=>financeService.linkStatus(req.user.id,req.params.id)));
router.post("/:id/finance/link",verifyToken,
  handler(req=>financeService.linkPilot(req.user.id,req.params.id)));
router.get("/:id/finance/summary",verifyToken,
  handler(req=>financeService.summary(req.user.id,req.params.id)));
router.get("/:id/finance/report/:year",verifyToken,
  handler(req=>financeService.annualReport(req.user.id,req.params.id,req.params.year)));
router.get("/:id/finance/investments/:year",verifyToken,
  handler(async req=>{
    const member=await service.membership(req.user.id,req.params.id);
    return investmentFinance.report(req.user.id,req.params.id,req.params.year,member);
  }));
router.get("/:id/finance/bank-matches/:year",verifyToken,
  handler(req=>bankKsefMatches.review(req.user.id,req.params.id,req.params.year)));
router.get("/:id/finance/documents",verifyToken,
  handler(async req=>{
    const member=await service.membership(req.user.id,req.params.id);
    const [documents,projects]=await Promise.all([
      financeService.documents(req.user.id,req.params.id,req.query),
      investmentFinance.visibleProjects(req.user.id,req.params.id,member.role)
    ]);
    if(projects===null)return documents;
    const allowed=new Set(projects.map(project=>project.id));
    return {...documents,items:documents.items.map(row=>
      row.project&&!allowed.has(row.project.id)?{...row,project:null}:row)};
  }));
router.patch("/:id/finance/documents/:documentId/project",verifyToken,
  handler(req=>financeService.assignProject(req.user.id,req.params.id,req.params.documentId,req.body?.projectId)));
router.get("/:id/finance/projects",verifyToken,
  handler(async req=>{
    const member=await service.membership(req.user.id,req.params.id);
    const projects=await investmentFinance.visibleProjects(req.user.id,req.params.id,member.role);
    return projects===null?financeService.projects(req.user.id,req.params.id):{items:projects};
  }));
router.get("/:id/finance/members",verifyToken,
  handler(req=>financeService.members(req.user.id,req.params.id)));
router.patch("/:id/finance/members/:membershipId",verifyToken,
  handler(req=>financeService.setPermission(req.user.id,req.params.id,
    req.params.membershipId,req.body?.financeAccess)));

router.get("/:id",verifyToken,handler(req=>service.details(req.user.id,req.params.id)));
router.patch("/:id/branding",verifyToken,
  handler(req=>service.changeBranding(req.user.id,req.params.id,req.body)));
router.get("/:id/members",verifyToken,handler(req=>service.members(req.user.id,req.params.id)));
router.post("/:id/invitations",verifyToken,
  handler(req=>service.invite(req.user.id,req.params.id,req.body)));
router.post("/:id/members/:membershipId/activate",verifyToken,
  handler(req=>service.activateMember(req.user.id,req.params.id,req.params.membershipId)));
router.delete("/:id/members/:membershipId",verifyToken,
  handler(req=>service.revoke(req.user.id,req.params.id,req.params.membershipId)));
router.post("/:id/domains",verifyToken,
  handler(req=>service.requestDomain(req.user.id,req.params.id,req.body)));
router.get("/:id/domains/:domainId",verifyToken,
  handler(req=>service.domainInstructions(req.user.id,req.params.id,req.params.domainId)));
router.post("/:id/domains/:domainId/verify",verifyToken,
  handler(req=>service.verifyDomain(req.user.id,req.params.id,req.params.domainId)));
const { OrganizationMemoryService } = require("../services/OrganizationMemoryService");
const businessMemory = new OrganizationMemoryService();
router.get("/:id/business-memory", verifyToken, handler(req => businessMemory.list(req.user.id, req.params.id)));
router.post("/:id/business-memory", verifyToken, handler(req => businessMemory.save(req.user.id, req.params.id, req.body)));
router.put("/:id/business-memory/:memoryId", verifyToken, handler(req => businessMemory.save(req.user.id, req.params.id, req.body, req.params.memoryId)));
router.delete("/:id/business-memory/:memoryId", verifyToken, handler(req => businessMemory.remove(req.user.id, req.params.id, req.params.memoryId)));

router.get("/:id/investments",verifyToken,
  handler(req=>investmentService.list(req.user.id,req.params.id)));
router.get("/:id/investments/:investmentId",verifyToken,
  handler(req=>investmentService.panel(req.user.id,req.params.id,req.params.investmentId)));
router.get("/:id/investments/:investmentId/finance",verifyToken,
  handler(async req=>{
    const {investment}=await investmentService.requireInvestment(req.user.id,req.params.id,req.params.investmentId);
    return investmentFinance.forInvestment(req.user.id,req.params.id,investment,req.query.year,req.query.offset);
  }));
function budgetYear(input) {
  if (typeof input !== "string" || !/^\d{4}$/.test(input) || Number(input) < 2020 || Number(input) > 2100)
    throw new OrganizationError("Nieprawidłowy rok budżetu.");
  return Number(input);
}

router.get("/:id/investments/:investmentId/budget", verifyToken, handler(async req => {
  const { id, investmentId } = req.params;
  const year = budgetYear(req.query.year);
  const { role } = await bankAccess.authorize(req.user.id, id);
  await investmentService.requireInvestment(req.user.id, id, investmentId);
  const items = await prisma.investmentBudget.findMany({
    where: { investmentId, year, investment: { organizationId: id } },
    orderBy: { currency: "asc" },
    select: { currency: true, plannedNet: true, forecastNet: true, updatedAt: true }
  });
  return { year, canEdit: role === "OWNER", items };
}));

router.put("/:id/investments/:investmentId/budget/:currency", verifyToken, handler(async req => {
  const { id, investmentId, currency } = req.params;
  const year = budgetYear(req.query.year);
  const { role } = await bankAccess.authorize(req.user.id, id);
  if (role !== "OWNER") throw new OrganizationError("Edycja budżetu wymaga roli właściciela spółki.", 403);
  await investmentService.requireInvestment(req.user.id, id, investmentId);
  if (!/^[A-Z]{3}$/.test(currency)) throw new OrganizationError("Podaj kod waluty z trzech wielkich liter.");
  const parse = value => {
    if (value === "") return null;
    if (typeof value !== "string" || !/^\d{1,16}([,.]\d{1,2})?$/.test(value))
      throw new OrganizationError("Podaj nieujemną kwotę netto z maksymalnie dwoma miejscami dziesiętnymi.");
    return value.replace(",", ".");
  };
  const data = { plannedNet: parse(req.body?.plannedNet), forecastNet: parse(req.body?.forecastNet) };
  return prisma.investmentBudget.upsert({
    where: { investmentId_year_currency: { investmentId, year, currency } },
    update: data, create: { investmentId, year, currency, ...data },
    select: { currency: true, plannedNet: true, forecastNet: true }
  });
}));

router.get("/:id/investments/:investmentId/report", verifyToken, async (req, res) => {
  const { id, investmentId } = req.params;
  const { format, year: queryYear } = req.query;
  const year = Number(queryYear);
  if (!["pdf", "xlsx"].includes(format) || typeof queryYear !== "string" ||
      !/^\d{4}$/.test(queryYear) || year < 2020 || year > 2100) {
    return res.status(400).json({ success: false, error: "Nieprawidłowy format lub rok raportu." });
  }
  try {
    const userId = req.user.id;
    const { investment, tasks, documents, reports, moreTasks } = await investmentService.panel(userId, id, investmentId);
    let finance;
    try {
      finance = await investmentFinance.forInvestment(userId, id, investment, year, 0);
    } catch (error) {
      if (!(error instanceof OrganizationError) || ![403, 404].includes(error.status)) throw error;
    }
    let budgets = [];
    try {
      await bankAccess.authorize(userId, id);
      budgets = await prisma.investmentBudget.findMany({
        where: { investmentId, year, investment: { organizationId: id } },
        orderBy: { currency: "asc" }, select: { currency: true, plannedNet: true, forecastNet: true }
      });
    } catch (error) {
      if (!(error instanceof OrganizationError) || error.status !== 403) throw error;
    }
    const asOf = value => value ? new Date(value).toISOString().slice(0, 10) : "Brak";
    const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
    const lines = [
      "Raport inwestycji · " + clean(investment.name),
      "Rok faktur: " + year + " · Stan: " + asOf(new Date()),
      "Status: " + clean(investment.status),
      "Postęp: " + (investment.progress == null ? "Brak pomiaru" : investment.progress + "%"),
      "",
      "Finanse z przypisanych faktur KSeF",
      ...(finance?.profitability?.length ? finance.profitability.map(row => [
        row.currency, "przychody netto " + (row.netSales ?? "brak"), "koszty netto " + (row.netCosts ?? "brak"),
        "wynik netto " + (row.netResult ?? "brak"), "marża " + (row.marginPercent == null ? "brak" : row.marginPercent + "%")
      ].join(" · ")) : [finance ? "Brak rozliczonych danych finansowych w tym zakresie." : "Finanse niedostępne dla zalogowanego użytkownika."]),
      ...(budgets.length ? ["", "Budżet kosztów netto — wartości wprowadzone przez właściciela",
        ...budgets.map(row => row.currency + " · plan " + (row.plannedNet ?? "brak") + " · prognoza " + (row.forecastNet ?? "brak"))] : []),
      "", "Zadania",
      ...tasks.map(task => clean(task.title) + " · " + clean(task.status) + " · termin " + asOf(task.dueDate)),
      ...(moreTasks ? ["Lista ograniczona do 100 najnowszych zadań."] : []),
      "", "Dokumenty i sprawozdania",
      ...[...documents, ...reports].map(file => clean(file.name) + " · " + asOf(file.createdAt))
    ];
    const output = await require("../services/ChatReportExport").exportChatReport(format, lines.join("\n"));
    await investmentService.requireInvestment(userId, id, investmentId);
    if (finance) await financeService.accessible(userId, id);
    if (budgets.length) await bankAccess.authorize(userId, id);
    res.set("X-Content-Type-Options", "nosniff");
    return res.attachment("raport-inwestycji-" + year + "." + format).type(output.contentType).send(output.body);
  } catch (error) {
    const status = error instanceof OrganizationError ? error.status : 503;
    if (status >= 500) console.error("[Investment report] Read failed", error?.name, error?.code);
    return res.status(status).json({ success: false, error: status >= 500 ? "Raport jest niedostępny." : error.message });
  }
});
router.post("/:id/investments/:investmentId/tasks",verifyToken,
  handler(async req=>{
    const {investment}=await investmentService.requireInvestment(req.user.id,req.params.id,req.params.investmentId);
    return service.createCompanyTask(req.user.id,req.params.id,req.body,investment.id);
  }));
router.patch("/:id/investments/:investmentId/tasks/:taskId",verifyToken,
  handler(async req=>{
    const {investment}=await investmentService.requireInvestment(req.user.id,req.params.id,req.params.investmentId);
    return service.setCompanyTaskStatus(req.user.id,req.params.id,req.params.taskId,req.body?.status,investment.id);
  }));
router.patch("/:id/investments/:investmentId/records",verifyToken,
  handler(req=>investmentService.attach(req.user.id,req.params.id,req.params.investmentId,req.body)));
router.post("/:id/investments",verifyToken,
  handler(req=>investmentService.create(req.user.id,req.params.id,req.body)));
router.patch("/:id/investments/:investmentId",verifyToken,
  handler(req=>investmentService.update(req.user.id,req.params.id,req.params.investmentId,req.body)));

router.put("/:id/investments/:investmentId/assignees",verifyToken,
  handler(req=>investmentService.assignMembers(req.user.id,req.params.id,
    req.params.investmentId,req.body)));

router.get("/:id/workspace",verifyToken,handler(req=>service.workspace(req.user.id,req.params.id)));
router.post("/:id/workspace/tasks",verifyToken,
  handler(req=>service.createCompanyTask(req.user.id,req.params.id,req.body)));
router.patch("/:id/workspace/tasks/:taskId",verifyToken,
  handler(req=>service.setCompanyTaskStatus(req.user.id,req.params.id,req.params.taskId,
    req.body?.status)));

router.post("/", verifyToken, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const slug = typeof req.body?.slug === "string" ? req.body.slug.trim().toLowerCase() : "";
  if (name.length < 2 || name.length > 120 ||
      !/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(slug)) {
    return res.status(400).json({ success: false, error: "Podaj nazwę firmy i identyfikator (3–40 małych liter, cyfr lub łączników)." });
  }
  try {
    const organization = await prisma.organization.create({
      data: {
        name,
        slug,
        displayName: name,
        memberships: { create: { userId: req.user.id, role: "OWNER" } }
      },
      select: { id: true, name: true, slug: true, displayName: true, status: true }
    });
    res.status(201).json({ success: true, data: organization });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({ success: false, error: "Ten identyfikator firmy jest już zajęty." });
    }
    res.status(500).json({ success: false, error: "Nie udało się utworzyć konta firmowego." });
  }
});


const {importStatement}=require("../services/BankStatementImportService");
router.post("/:id/bank/statements",verifyToken,async(req,res)=>{
 try{
  const data=await importStatement(req.user.id,req.params.id,req.body);
  return res.status(201).json({success:true,data});
 }catch(error){
  const status=error instanceof OrganizationError?error.status||403:
   error?.code==="P2002"?409:
   /Nieprawidłowa|Podaj |Saldo |Data musi|Wyciąg /.test(error?.message||"")?400:500;
  return res.status(status).json({success:false,error:status===500?
   "Nie udało się zaimportować wyciągu.":error.message});
 }
});
router.get("/:id/bank/statements",verifyToken,async(req,res)=>{
 try{
  const membership=await prisma.organizationMembership.findFirst({
   where:{userId:req.user.id,organizationId:req.params.id,status:"ACTIVE",organization:{status:"ACTIVE"}},
   select:{role:true,financeAccess:true}
  });
  if(!membership)return res.status(403).json({success:false,error:"Brak dostępu do firmy."});
  if(membership.role!=="OWNER"&&!membership.financeAccess)
   return res.status(403).json({success:false,error:"Nie masz dostępu do finansów tej firmy."});
  const data=await prisma.bankStatement.findMany({where:{organizationId:req.params.id},
   orderBy:{periodEnd:"desc"},take:50,
   select:{id:true,statementNumber:true,periodEnd:true,openingBalance:true,closingBalance:true,transactionCount:true,
    bankAccount:{select:{label:true,iban:true}}}});
  return res.json({success:true,data:data.map(x=>({...x,openingBalance:x.openingBalance?.toString()??null,
   closingBalance:x.closingBalance?.toString()??null,bankAccount:{label:x.bankAccount.label,ibanSuffix:x.bankAccount.iban.slice(-4)}}))});
 }catch(error){
  const status=error instanceof OrganizationError?error.status||403:500;
  return res.status(status).json({success:false,error:status===500?"Nie udało się pobrać wyciągów.":error.message});
 }
});


const multer = require("multer");
const pdfParse = require("pdf-parse");
const bankPdfUpload = multer({
 storage: multer.memoryStorage(),
 limits: { fileSize: 15 * 1024 * 1024, files: 1 },
 fileFilter: (_req,file,cb) => cb(null, file.mimetype === "application/pdf" || /\.pdf$/i.test(file.originalname))
});
router.post("/:id/bank/pdf-preview",verifyToken,(req,res)=>{
 bankPdfUpload.single("file")(req,res,async error=>{
  if(error)return res.status(400).json({success:false,error:"PDF jest za duży lub nieprawidłowy (limit 15 MB)."});
  if(!req.file)return res.status(400).json({success:false,error:"Wybierz plik PDF."});
  try{
   await bankAccess.authorize(req.user.id,req.params.id,{ownerOnly:true});
   if(req.file.buffer.subarray(0,5).toString()!=="%PDF-")return res.status(400).json({success:false,error:"Plik nie jest dokumentem PDF."});
   const parsed=await pdfParse(req.file.buffer,{max:150});
   const lines=String(parsed.text||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,15000);
   if(!lines.length)return res.status(422).json({success:false,error:"PDF nie zawiera tekstu. Skan wymaga OCR i ręcznej weryfikacji."});
   const source=String(parsed.text||"");
   // Preview only: extract candidates without writing any financial records.
    const statementNumbers = Array.from(new Set((source.match(/\b\d{4}\s*\/\s*\d{1,5}\b/g) || []).map(v => v.replace(/\s/g, "")))).slice(0, 50);
    const accountNumbers = Array.from(new Set((source.match(/(?:PL\s*)?(?:\d[\s-]*){26}/g) || []).map(v => v.replace(/[\s-]/g, "")).filter(v => /^(?:PL)?\d{26}$/.test(v)))).slice(0, 50);
   return res.json({success:true,data:{pages:parsed.numpages,lines,statementNumbers,accountNumbers,
    requiresReview:true,warning:"Wykryto "+statementNumbers.length+" numerów wyciągów i "+accountNumbers.length+" rachunków. Automatyczny zapis jest zablokowany do czasu zgodności liczby operacji i sald każdego wyciągu."}});
  }catch(e){
   if(e instanceof OrganizationError)return res.status(e.status||403).json({success:false,error:e.message});
   return res.status(422).json({success:false,error:"Nie udało się odczytać PDF. Sprawdź format i zabezpieczenia dokumentu."});
  }
 });
});

module.exports = router;

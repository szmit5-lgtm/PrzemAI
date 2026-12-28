"use strict";

// Keep the endpoint separate from ChatController and GeneralAgentService.
function registerFinanceSkillRoute(router, verifyToken, registry) {
  router.get("/:id/skills/finance-summary/:year",
    (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); },
    verifyToken,
    async (req, res) => {
      try {
        if (!/^(?:20[2-9][0-9]|2100)$/.test(req.params.year) ||
            !/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id) ||
            Object.keys(req.query || {}).length !== 0 ||
            req.params.id === "personal") {
          return res.status(400).json({success:false,error:"Nieprawidłowe parametry raportu."});
        }
        // Identity comes exclusively from verifyToken. Path ID is untrusted and
        // checked via GeneralAgentSources.authorize/load on every request.
        const data = await registry.run(
          {userId:req.user?.id,organizationId:req.params.id},
          {key:"finance-summary",year:Number(req.params.year)}
        );
        return res.json({success:true,data});
      } catch(error) {
        const status = [400,403,503].includes(error?.status) ? error.status : 503;
        return res.status(status).json({success:false,error:status===403
          ? "Raport niedostępny w tym zakresie."
          : status===400 ? "Nieprawidłowe parametry raportu." : "Źródło danych raportu chwilowo niedostępne."});
      }
    });
}
module.exports = {registerFinanceSkillRoute};

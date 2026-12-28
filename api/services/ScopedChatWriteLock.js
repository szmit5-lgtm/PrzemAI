"use strict";

const LIMIT=500;
function unavailable(shared=false){
  return Object.assign(new Error("Rozmowa jest niedostępna w tym zakresie."),
    shared?{status:403}:{code:"CHAT_CONVERSATION_NOT_FOUND"});
}
function validPin(kind,org){
  return kind==="personal"?org===null:kind==="company"&&typeof org==="string"&&org.length>0;
}

// Every writer must call this helper; no provider/network call occurs inside
// the transaction. A company pin is introduced by an explicit user turn only.
// Existing unmarked legacy threads remain unmarked, with no background migration.
async function appendScopedChatMessage(db,data,id=null){
  return db.$transaction(async tx=>{
    const locked=await tx.$queryRaw`
      SELECT "id","channel","archivedAt" FROM "ChatConversation"
      WHERE "id"=${data.conversationId} FOR UPDATE
    `;
    const conversation=locked[0];
    const meta=data.metadata;
    const org=meta?.organizationId??null;
    const kind=meta?.workspaceScope??null;
    const shared=Boolean(meta?.sharedChannel);
    if(!conversation||conversation.archivedAt)throw unavailable(shared);
    if(conversation.channel==="WEB"){
      const pins=await tx.$queryRaw`
        SELECT DISTINCT "metadata"->>'workspaceScope' AS kind,
          "metadata"->>'organizationId' AS org
        FROM "ChatMessage" WHERE "conversationId"=${data.conversationId}
          AND "role"='user' AND "metadata"->>'workspaceScope' IN ('personal','company')
        LIMIT 3
      `;
      if(pins.length>1||pins.some(p=>!validPin(p.kind,p.org)))throw unavailable(shared);
      const pin=pins[0];
      if(kind!==null&&!validPin(kind,org))throw unavailable(shared);
      if(pin?.kind==="personal"&&(kind!=="personal"||org!==null||shared))throw unavailable(shared);
      if(pin?.kind==="company"&&(org!==pin.org||kind==="personal"))throw unavailable(shared);
      if(data.role==="user"&&kind!==null){
        const rows=await tx.$queryRaw`
          SELECT "role","metadata"->>'workspaceScope' AS kind,
            "metadata"->>'organizationId' AS org
          FROM "ChatMessage" WHERE "conversationId"=${data.conversationId}
          LIMIT ${LIMIT+1}
        `;
        if(rows.length>LIMIT||rows.length&&!rows.some(row=>row.role==="user")||
          rows.some(row=>kind==="company"?(row.org!==org||row.kind==="personal"):
            (row.org!==null||row.kind!=="personal")))throw unavailable(shared);
      }
      if(data.role==="user"&&shared){
        const [check]=await tx.$queryRaw`
          SELECT EXISTS(SELECT 1 FROM "ChatMessage" WHERE "conversationId"=${data.conversationId} AND "role"='user') AS present,
            EXISTS(SELECT 1 FROM "ChatMessage" WHERE "conversationId"=${data.conversationId}
              AND "role"='user' AND ("metadata"->>'organizationId') IS DISTINCT FROM ${org}::text) AS mismatch
        `;
        if(!check.present||check.mismatch)throw unavailable(true);
      }
    }
    if(!id)return tx.chatMessage.create({data});
    await tx.chatMessage.createMany({data:{...data,id},skipDuplicates:true});
    const result=await tx.chatMessage.findUnique({where:{id}});
    // Do not successfully reuse a legacy unmarked id as an explicit pin.
    if(kind!==null&&(result?.conversationId!==data.conversationId||
        result?.metadata?.workspaceScope!==kind||(result?.metadata?.organizationId??null)!==org))
      throw Object.assign(new Error("Identyfikator żądania należy do innej wiadomości."),{code:"CHAT_REQUEST_CONFLICT"});
    return result;
  },{isolationLevel:"ReadCommitted"});
}
module.exports={appendScopedChatMessage};

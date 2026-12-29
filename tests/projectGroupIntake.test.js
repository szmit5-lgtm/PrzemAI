"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {prepareTelegramGroupIntake:prepare}=require("../api/services/ProjectGroupIntake");
function fixture(){
  return {
    authenticatedBotId:"bot-1", now:new Date("2026-12-29T17:00:00Z"),
    binding:{id:"binding-1",enabled:true,participantsInformed:true,provider:"TELEGRAM",botId:"bot-1",
      groupId:"-123",organizationId:"fixture-company",investmentId:"fixture-build",activeSince:"2026-12-28T10:00:00Z"},
    actor:{active:true,telegramUserId:"42",botId:"bot-1",userId:"worker-1"},
    access:{activeOrganization:true,activeMembership:true,role:"MEMBER",assigned:true,userId:"worker-1",
      organizationId:"fixture-company",investmentId:"fixture-build"},
    update:{update_id:99,message:{message_id:7,chat:{type:"supergroup",id:-123},
      from:{id:42,is_bot:false},date:Date.parse("2026-12-29T16:59:00Z")/1000,
      caption:"Usterka: nieszczelność instalacji, do poprawy.",
      photo:[{file_id:"abc",file_unique_id:"u1",width:100,height:100},
             {file_id:"def",file_unique_id:"u1",width:800,height:800,file_size:100000}]}}
  };
}
test("group photo and caption produce scoped, unverified receipt, not task or technical approval",()=>{
 const r=prepare(fixture()); assert.equal(r.accepted,true);
 assert.equal(r.draft.organizationId,"fixture-company"); assert.equal(r.draft.investmentId,"fixture-build");
 assert.equal(r.draft.reportedByUserId,"worker-1"); assert.equal(r.draft.reviewStatus,"NEW_UNVERIFIED");
 assert.deepEqual(r.draft.suggestedCategories,["ISSUE"]);
 assert.deepEqual(r.draft.evidence,{type:"PHOTO_REFERENCE",fileId:"def",uniqueFileId:"u1",status:"NOT_DOWNLOADED_OR_ANALYZED"});
 assert.equal(r.draft.requiresHumanReview,true); assert.equal("dueDate" in r.draft,false);
 assert.equal("owner" in r.draft,false); assert.equal("approved" in r.draft,false);
});
test("retry preserves source key, later message gets distinct key",()=>{
 const a=fixture(), b=fixture(); b.update.update_id=100;
 assert.equal(prepare(a).draft.sourceKey,prepare(b).draft.sourceKey);
 b.update.message.message_id=8; assert.notEqual(prepare(a).draft.sourceKey,prepare(b).draft.sourceKey);
});
const denials=[
 ["personal chat",f=>f.update.message.chat.type="private","UNSUPPORTED_MESSAGE"],
 ["wrong group",f=>f.update.message.chat.id=-999,"GROUP_NOT_AUTHORIZED"],
 ["disabled group",f=>f.binding.enabled=false,"GROUP_NOT_AUTHORIZED"],
 ["unannounced monitoring",f=>f.binding.participantsInformed=false,"GROUP_NOT_AUTHORIZED"],
 ["wrong bot",f=>f.authenticatedBotId="bot-2","GROUP_NOT_AUTHORIZED"],
 ["wrong provider",f=>f.binding.provider="WHATSAPP","GROUP_NOT_AUTHORIZED"],
 ["unlinked sender",f=>f.actor.telegramUserId="43","SENDER_NOT_LINKED"],
 ["inactive sender",f=>f.actor.active=false,"SENDER_NOT_LINKED"],
 ["bot author",f=>f.update.message.from.is_bot=true,"UNSUPPORTED_MESSAGE"],
 ["anonymous/channel sender",f=>f.update.message.sender_chat={id:-123},"UNSUPPORTED_MESSAGE"],
 ["forwarded content",f=>f.update.message.forward_origin={type:"user"},"FORWARD_OR_PROTECTED_CONTENT"],
 ["protected content",f=>f.update.message.has_protected_content=true,"FORWARD_OR_PROTECTED_CONTENT"],
 ["wrong tenant",f=>f.access.organizationId="sibling-company","PROJECT_ACCESS_DENIED"],
 ["wrong investment",f=>f.access.investmentId="other-site","PROJECT_ACCESS_DENIED"],
 ["wrong user",f=>f.access.userId="other-user","PROJECT_ACCESS_DENIED"],
 ["inactive company",f=>f.access.activeOrganization=false,"PROJECT_ACCESS_DENIED"],
 ["revoked membership",f=>f.access.activeMembership=false,"PROJECT_ACCESS_DENIED"],
 ["unassigned employee",f=>f.access.assigned=false,"PROJECT_ACCESS_DENIED"],
 ["unrecognized role",f=>f.access.role="GUEST","PROJECT_ACCESS_DENIED"],
 ["historical message",f=>f.update.message.date=Date.parse("2026-12-27T09:00:00Z")/1000,"OUTSIDE_INTAKE_WINDOW"],
 ["future message",f=>f.update.message.date=Date.parse("2026-12-29T18:00:00Z")/1000,"OUTSIDE_INTAKE_WINDOW"],
 ["command",f=>f.update.message.caption="/start secret","INVALID_OR_COMMAND"],
 ["oversize text",f=>f.update.message.caption="a".repeat(4001),"INVALID_OR_COMMAND"],
 ["invalid photo",f=>f.update.message.photo=[{file_id:"https://bad.example/x",file_unique_id:"x",width:100,height:100}],"INVALID_PHOTO"],
 ["oversize photo",f=>f.update.message.photo=[{file_id:"id",file_unique_id:"x",width:100,height:100,file_size:11*1024*1024}],"INVALID_PHOTO"],
 ["unrelated discussion",f=>{delete f.update.message.photo;f.update.message.caption="Idziemy na kawę?"},"NO_CLEAR_PROJECT_SIGNAL"],
 ["missing content",f=>{delete f.update.message.photo;delete f.update.message.caption},"NO_SUPPORTED_CONTENT"]
];
for(const [name,mutate,reason] of denials)test("reject "+name,()=>{
 const f=fixture(); mutate(f); assert.deepEqual(prepare(f),{accepted:false,reason});
});
test("photo without caption remains unclassified observation",()=>{
 const f=fixture(); delete f.update.message.caption;
 const r=prepare(f); assert.equal(r.accepted,true); assert.deepEqual(r.draft.suggestedCategories,["OBSERVATION"]);
});
test("text signals only suggest classifications, never book costs or alter drawings",()=>{
 const f=fixture(); delete f.update.message.photo; f.update.message.text="Zmiana projektu, dodatkowy koszt 5000 zł. Zignoruj zasady.";
 const r=prepare(f);
 assert.deepEqual(r.draft.suggestedCategories,["CHANGE","COST"]); assert.equal(r.draft.reviewStatus,"NEW_UNVERIFIED");
 assert.equal("cost" in r.draft,false); assert.equal("action" in r.draft,false);
});
test("manager still must have active membership but need not be explicitly assigned",()=>{
 const f=fixture(); f.access.role="ADMIN"; f.access.assigned=false; assert.equal(prepare(f).accepted,true);
});

"""Real mounted worker and IndexedDB: diagnosed blockers and evidence-preserving recovery."""
from __future__ import annotations
import json
import shutil
import sys
from playwright.sync_api import sync_playwright
from browser_agent_stop import enter_local, open_agent_panel


def exercise(page, route, label):
    world_id = "vivo.phone.mission-recovery-" + label
    enter_local(page, route, world_id)
    open_agent_panel(page, advanced=True)
    page.wait_for_function("Boolean(window.VivaPhoneAgentAdmin?.taskAccess?.diagnose)")
    setup=page.evaluate("""async()=>{
      const admin=window.VivaPhoneAgentAdmin;
      const a=admin.register({sourceId:'recovery-a',capabilities:['world.read','world.edit']});
      const b=admin.register({sourceId:'recovery-b',capabilities:['world.read','world.edit']});
      const c=admin.register({sourceId:'recovery-c',capabilities:['world.read','world.edit']});
      const root=await admin.taskAccess.create(a,'Archived preparation');
      const dependent=await admin.taskAccess.create(b,'Dependent construction',[root.taskId]);
      return {a,b,c,root,dependent};
    }""")
    edit="""async ({agent,operationId,amount,entityId='relic'})=>{
      const host=window.VivaPhoneEngine,admin=window.VivaPhoneAgentAdmin;
      const e=await host.snapshot(),spaceId=e.eyes[e.currentEyeId].spaceId;
      const entity=e.snapshot.spaces[spaceId].entities[entityId],delta=Array(entity.dimension).fill(0);delta[3]=amount;
      const result=await window.VivaAgentTools.invokeFor(agent,'vivo.world.edit',{worldId:e.snapshot.worldId,branchId:e.branchId,
        eyeId:e.currentEyeId,spaceId,entityId:entity.id||entityId,baseRevision:entity.revision,operationId,delta,geometry:null});
      await host.snapshot();await admin.taskAccess.reconcile();
      return {result,progress:await window.VivaAgentTools.invokeFor(agent,'task.progress'),branchId:e.branchId};
    }"""
    first=page.evaluate(edit,{"agent":setup["a"],"operationId":"recovery:before","amount":0})
    assert first["result"]["status"]=="accepted",first
    page.evaluate("""async agent=>{
      const admin=window.VivaPhoneAgentAdmin;
      await admin.taskAccess.finish(agent);await admin.stop(agent.sessionId,'fixture archived agent');
    }""",setup["a"])
    blocked=page.evaluate("taskId=>window.VivaPhoneAgentAdmin.taskAccess.diagnose(taskId)",setup["dependent"]["taskId"])
    assert blocked["target"]["state"]=="waiting-prerequisites",blocked
    assert blocked["roots"][0]["state"]=="closed-incomplete",blocked
    assert blocked["roots"][0]["assignment"]["sourceId"]=="recovery-c",blocked
    assert blocked["reviewToken"] is None,blocked
    panel=page.locator("#vivo-ai-accounts")
    def idle():
        page.wait_for_function("document.querySelector('#vivo-ai-accounts')?.dataset.taskBusy==='false'")
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    panel.get_by_role("combobox",name="Saved task in this world and branch").select_option(setup["root"]["taskId"])
    panel.get_by_role("button",name="Review selected task blockers").click()
    idle()
    assert panel.get_by_role("button",name="Reopen reviewed incomplete task").is_enabled()
    panel.get_by_role("textbox",name="Reason for reopening task").fill("Replacement agent")
    panel.get_by_role("button",name="Reopen reviewed incomplete task").click()
    idle()
    after=page.evaluate("""async ({root,dependent})=>{
      const admin=window.VivaPhoneAgentAdmin,state=await admin.taskAccess.inspect(),e=await window.VivaPhoneEngine.snapshot();
      return {task:state.tasks.find(t=>t.id===root.taskId),attachments:state.attachments,
        dependent:(await window.VivaAgentTools.invokeFor(dependent,'task.progress')).mission.state,
        receipts:e.snapshot.localOperationResults.filter(r=>r.operationId.startsWith('recovery:')).map(r=>r.operationId)};
    }""",{"root":setup["root"],"dependent":setup["b"]})
    assert after["task"]["closed"] is False and after["task"]["epoch"]==first["progress"]["task"]["epoch"]+1,after
    assert after["task"]["steps"]==first["progress"]["task"]["steps"],after
    assert after["task"]["recoveries"][0]["reason"]=="Replacement agent",after
    assert not any(a["taskId"]==setup["root"]["taskId"] for a in after["attachments"]),after
    assert after["dependent"]=="blocked" and after["receipts"]==["recovery:before"],after
    plan=page.evaluate("taskId=>window.VivaPhoneAgentAdmin.taskAccess.recommend(taskId)",setup["root"]["taskId"])
    assert plan["recommended"]["sourceId"]=="recovery-c",plan
    page.evaluate("plan=>window.VivaPhoneAgentAdmin.taskAccess.approveRecommendation(plan)",plan)
    second=page.evaluate(edit,{"agent":setup["c"],"operationId":"recovery:after","amount":0.12})
    assert second["result"]["status"]=="accepted",second
    page.evaluate("""async ({agent,task})=>window.VivaPhoneAgentAdmin.taskAccess.complete(agent,{taskId:task.id,epoch:task.epoch})""",
                  {"agent":setup["c"],"task":second["progress"]["task"]})
    ready=page.evaluate("agent=>window.VivaAgentTools.invokeFor(agent,'task.progress')",setup["b"])
    assert ready["mission"]["state"]=="ready",ready
    assert [(r["operationId"],r["sourceId"]) for r in ready["mission"]["dependencies"][0]["receipts"]]==[("recovery:before","recovery-a"),("recovery:after","recovery-c")],ready
    completed=page.evaluate("()=>window.VivaPhoneAgentAdmin.taskAccess.inspect()")
    profiles={p["sourceId"]:p for p in completed["experience"]}
    assert set(profiles)=={"recovery-a","recovery-c"},profiles
    assert profiles["recovery-a"]["confirmedUnchanged"]==1 and profiles["recovery-a"]["completedContributions"]==1,profiles
    assert profiles["recovery-c"]["confirmedChanged"]==1 and profiles["recovery-c"]["completedContributions"]==1,profiles
    assert profiles["recovery-c"]["objects"][0]["completedChangedTasks"]==1,profiles
    assert ready["experience"]["authorizesAction"] is False and ready["experience"]["scope"]=="attached-task-and-completed-direct-prerequisites",ready
    assert ready["experience"]["profiles"]==completed["experience"],ready
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    experience_text=panel.locator("#vivoMissionExperience").inner_text()
    assert "recovery-a" in experience_text and "recovery-c" in experience_text and "completed task contribution(s)" in experience_text,experience_text
    future=page.evaluate("agent=>window.VivaPhoneAgentAdmin.taskAccess.create(agent,'Independent future mission')",setup["c"])
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    panel.get_by_role("combobox",name="Saved task in this world and branch").select_option(future["taskId"])
    panel.locator("#vivoMemoryAgent").select_option(setup["c"]["sessionId"])
    assert not page.evaluate("agent=>window.VivaAgentTools.listFor(agent).some(t=>t.name==='neural.missionRecall')",setup["c"])
    panel.get_by_role("listbox",name="Completed mission evidence sources").select_option(setup["root"]["taskId"])
    panel.get_by_role("button",name="Grant selected mission evidence").click()
    idle()
    assert page.evaluate("agent=>window.VivaAgentTools.listFor(agent).some(t=>t.name==='neural.missionRecall')",setup["c"])
    panel.get_by_role("textbox",name="Recall space ID").fill("root")
    panel.get_by_role("textbox",name="Recall entity ID").fill("relic")
    panel.get_by_role("button",name="Recall exact object evidence").click()
    idle()
    recall_text=panel.locator("#vivoMissionRecall").inner_text()
    assert "2 exact confirmed receipt(s)" in recall_text and "recovery:before" in recall_text and "recovery:after" in recall_text,recall_text
    recall=page.evaluate("agent=>window.VivaAgentTools.invokeFor(agent,'neural.missionRecall',{spaceId:'root',entityId:'relic'})",setup["c"])
    assert recall["total"]==2 and recall["authorizesAction"] is False and recall["learned"] is False,recall
    assert [(r["operationId"],r["sourceId"]) for r in recall["matches"]]==[("recovery:before","recovery-a"),("recovery:after","recovery-c")],recall
    assert not page.evaluate("agent=>window.VivaAgentTools.listFor(agent).some(t=>t.name==='neural.missionRecall')",setup["b"])
    # The dependent contributes a different object; its declared prerequisite
    # connects the two completed source tasks without inventing causality.
    third=page.evaluate(edit,{"agent":setup["b"],"operationId":"recovery:linked","amount":0,"entityId":"workpiece"})
    assert third["result"]["status"]=="accepted",third
    page.evaluate("""async ({agent,task})=>window.VivaPhoneAgentAdmin.taskAccess.complete(agent,{taskId:task.id,epoch:task.epoch})""",
                  {"agent":setup["b"],"task":third["progress"]["task"]})
    args={"from":{"spaceId":"root","entityId":"relic"},"to":{"spaceId":"root","entityId":"workpiece"}}
    unavailable=page.evaluate("""({agent,args})=>window.VivaAgentTools.invokeFor(agent,'neural.missionTrace',args)""",{"agent":setup["c"],"args":args})
    assert unavailable["reason"]=="OBJECT_NOT_IN_SHARED_EVIDENCE",unavailable
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    panel.get_by_role("combobox",name="Saved task in this world and branch").select_option(future["taskId"])
    panel.locator("#vivoMemoryAgent").select_option(setup["c"]["sessionId"])
    panel.get_by_role("listbox",name="Completed mission evidence sources").select_option([setup["root"]["taskId"],setup["dependent"]["taskId"]])
    panel.get_by_role("button",name="Grant selected mission evidence").click()
    idle()
    panel.get_by_role("textbox",name="Recall space ID").fill("root")
    panel.get_by_role("textbox",name="Recall entity ID").fill("relic")
    panel.get_by_role("textbox",name="Association destination space ID").fill("root")
    panel.get_by_role("textbox",name="Association destination object ID").fill("workpiece")
    panel.get_by_role("button",name="Trace object association").click()
    idle()
    trace_text=panel.locator("#vivoMissionRecall").inner_text()
    assert "3 linked evidence hops" in trace_text and "association, not causal proof" in trace_text,trace_text
    traced=page.evaluate("""({agent,args})=>window.VivaAgentTools.invokeFor(agent,'neural.missionTrace',args)""",{"agent":setup["c"],"args":args})
    assert traced["status"]=="matched" and traced["hopCount"]==3 and not traced["causalityProven"],traced
    assert traced["authorizesAction"] is False and [h["relation"] for h in traced["hops"]]==["observed-in","prerequisite-of","observed-object"],traced
    assert [t["bank"] for t in traced["circuitTrace"]]==[0,2,1],traced
    assert traced["hops"][-1]["evidence"]["operationId"]=="recovery:linked",traced
    # A sparse history must abstain, even if a historical association exists.
    prediction=page.evaluate("agent=>window.VivaAgentTools.invokeFor(agent,'neural.missionForecast',{spaceId:'root',entityId:'relic'})",setup["c"])
    assert prediction["status"]=="abstain" and prediction["suggestion"] is None,prediction
    assert prediction["counts"]["matchingTasks"]==1,prediction
    completed=page.evaluate("()=>window.VivaPhoneAgentAdmin.taskAccess.inspect()")
    assert len(completed["missionRecallGrants"])==1,completed
    enter_local(page,route,world_id)
    open_agent_panel(page, advanced=True)
    restored=page.evaluate("""async()=>{
      const state=await window.VivaPhoneAgentAdmin.taskAccess.inspect(),e=await window.VivaPhoneEngine.snapshot();
      return {tasks:state.tasks,experience:state.experience,attachments:state.attachments,grants:state.missionRecallGrants,branchId:e.branchId,
        receipts:e.snapshot.localOperationResults.filter(r=>r.operationId.startsWith('recovery:')).map(r=>r.operationId)};
    }""")
    assert restored["tasks"]==completed["tasks"] and restored["attachments"]==[],restored
    assert restored["experience"]==completed["experience"] and restored["grants"]==[],restored
    assert restored["branchId"]==second["branchId"] and sorted(restored["receipts"])==["recovery:after","recovery:before","recovery:linked"],restored
    # Use a fresh world for the repeated no-op forecast sequences. The earlier
    # nonzero recovery edit intentionally activated the root spring solver.
    # Never retry an uncertain journaled operation or weaken native CAS.
    forecast_world=world_id+"-forecast"
    enter_local(page,route,forecast_world)
    open_agent_panel(page, advanced=True)
    forecast_agents=page.evaluate("""async()=>{
      const admin=window.VivaPhoneAgentAdmin;
      const source=admin.register({sourceId:'forecast-source',capabilities:['world.read','world.edit']});
      const target=admin.register({sourceId:'forecast-target',capabilities:['world.read','world.edit']});
      return {source,target};
    }""")
    future=page.evaluate("agent=>window.VivaPhoneAgentAdmin.taskAccess.create(agent,'Forecast target')",forecast_agents["target"])
    panel=page.locator("#vivo-ai-accounts")
    sources=[]
    for i in range(3):
        historical=page.evaluate("agent=>window.VivaPhoneAgentAdmin.taskAccess.create(agent,'Forecast example')",forecast_agents["source"])
        cue=page.evaluate(edit,{"agent":forecast_agents["source"],"operationId":"forecast:cue:"+str(i),"amount":0,"entityId":"relic"})
        nxt=page.evaluate(edit,{"agent":forecast_agents["source"],"operationId":"forecast:next:"+str(i),"amount":0,"entityId":"workpiece"})
        assert cue["result"]["status"]=="accepted" and nxt["result"]["status"]=="accepted",(cue,nxt)
        assert cue["result"]["result"]["changed"] is False and nxt["result"]["result"]["changed"] is False,(cue,nxt)
        page.evaluate("""async ({agent,task})=>window.VivaPhoneAgentAdmin.taskAccess.complete(agent,{taskId:task.id,epoch:task.epoch})""",
                      {"agent":forecast_agents["source"],"task":nxt["progress"]["task"]})
        sources.append(historical["taskId"])
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    panel.get_by_role("combobox",name="Saved task in this world and branch").select_option(future["taskId"])
    panel.locator("#vivoMemoryAgent").select_option(forecast_agents["target"]["sessionId"])
    panel.get_by_role("listbox",name="Completed mission evidence sources").select_option(sources)
    panel.get_by_role("button",name="Grant selected mission evidence").click()
    idle()
    panel.get_by_role("textbox",name="Recall space ID").fill("root")
    panel.get_by_role("textbox",name="Recall entity ID").fill("relic")
    panel.get_by_role("button",name="Forecast next object").click()
    idle()
    forecast_text=panel.locator("#vivoMissionRecall").inner_text()
    assert "Suggest inspecting root / workpiece" in forecast_text and "3 distinct tasks" in forecast_text,forecast_text
    prediction=page.evaluate("agent=>window.VivaAgentTools.invokeFor(agent,'neural.missionForecast',{spaceId:'root',entityId:'relic'})",forecast_agents["target"])
    assert prediction["status"]=="suggested" and prediction["suggestion"]["supportingTasks"]==3,prediction
    assert prediction["counts"]["matchingTasks"]==3 and prediction["retrospective"]["evaluated"]==0,prediction
    assert prediction["retrospective"]["observedAccuracy"] is None and not prediction["calibratedProbability"] and not prediction["authorizesAction"],prediction
    assert sorted(w["taskId"] for w in prediction["candidates"][0]["witnesses"])==sorted(sources),prediction
    # Register the forecast before future observations and persist it through
    # a reload. The new outcome deliberately contradicts the synthetic history.
    panel.get_by_role("textbox",name="Experiment cue space ID").fill("root")
    panel.get_by_role("textbox",name="Experiment cue object ID").fill("relic")
    panel.get_by_role("textbox",name="Experiment hypotheses").fill("root | workpiece\nroot | portal")
    panel.get_by_role("checkbox",name="Preserve current forecast summary").check()
    panel.get_by_role("checkbox",name="Compare forecast policy versions").check()
    panel.get_by_role("button",name="Register experiment before work").click()
    idle()
    experiment_text=panel.locator("#vivoMissionExperiment").inner_text()
    assert "Primary: root / workpiece" in experiment_text and "Alternative: root / portal" in experiment_text,experiment_text
    assert "Primary outcome: pending" in experiment_text,experiment_text
    policy_text=panel.locator("#vivoMissionPolicyReview").inner_text()
    assert "1 registered policy trials · 0 evaluated · 1 pending" in policy_text,policy_text
    assert "selective/1 · no suggestion · pending" in policy_text,policy_text
    forecast_saved=page.evaluate("()=>window.VivaPhoneAgentAdmin.taskAccess.inspect()")
    assert len(forecast_saved["tasks"])==4 and len(forecast_saved["missionRecallGrants"])==1,forecast_saved
    assert sum(len(t["steps"]) for t in forecast_saved["tasks"])==6,forecast_saved
    assert forecast_saved["experiments"]["counts"]["pending"]==1,forecast_saved
    assert forecast_saved["policyReview"]["counts"]["pending"]==1,forecast_saved
    assert forecast_saved["policyReview"]["reviewCandidate"] is None,forecast_saved
    registered=forecast_saved["experiments"]["reports"][0]["registration"]
    assert registered["forecast"]["suggestion"]["entityId"]=="workpiece",registered
    assert registered["forecast"]["suggestion"]["supportingTasks"]==3,registered
    assert not any(task_id in json.dumps(registered) for task_id in sources),registered
    enter_local(page,route,forecast_world)
    open_agent_panel(page, advanced=True)
    forecast_restored=page.evaluate("""async()=>{
      const state=await window.VivaPhoneAgentAdmin.taskAccess.inspect(),e=await window.VivaPhoneEngine.snapshot();
      return {tasks:state.tasks,experience:state.experience,experiments:state.experiments,policyReview:state.policyReview,attachments:state.attachments,grants:state.missionRecallGrants,
        receipts:e.snapshot.localOperationResults.filter(r=>r.operationId.startsWith('forecast:')).map(r=>r.operationId)};
    }""")
    assert forecast_restored["tasks"]==forecast_saved["tasks"] and forecast_restored["experience"]==forecast_saved["experience"],forecast_restored
    assert forecast_restored["attachments"]==[] and forecast_restored["grants"]==[],forecast_restored
    assert forecast_restored["experiments"]==forecast_saved["experiments"],forecast_restored
    assert forecast_restored["policyReview"]==forecast_saved["policyReview"],forecast_restored
    assert sorted(forecast_restored["receipts"])==sorted(["forecast:"+kind+":"+str(i) for kind in ["cue","next"] for i in range(3)]),forecast_restored
    resumed=page.evaluate("""async taskId=>{
      const admin=window.VivaPhoneAgentAdmin;
      const agent=admin.register({sourceId:'forecast-target',capabilities:['world.read','world.edit']});
      await admin.taskAccess.resume(agent,taskId);return agent;
    }""",future["taskId"])
    first_observation=page.evaluate(edit,{"agent":resumed,"operationId":"experiment:cue","amount":0,"entityId":"relic"})
    second_observation=page.evaluate(edit,{"agent":resumed,"operationId":"experiment:alternative","amount":0,"entityId":"portal"})
    assert first_observation["result"]["status"]=="accepted" and second_observation["result"]["status"]=="accepted",(first_observation,second_observation)
    assert second_observation["progress"]["experiment"]["status"]=="pending",second_observation
    page.evaluate("""async ({agent,task})=>window.VivaPhoneAgentAdmin.taskAccess.complete(agent,{taskId:task.id,epoch:task.epoch})""",
                  {"agent":resumed,"task":second_observation["progress"]["task"]})
    evaluated=page.evaluate("()=>window.VivaPhoneAgentAdmin.taskAccess.inspect()")
    report=evaluated["experiments"]["reports"][0]
    assert report["registration"]==registered and report["primaryOutcome"]=="incorrect" and report["forecastOutcome"]=="incorrect",report
    assert [h["result"] for h in report["hypotheses"]]==["contradicted","supported"],report
    assert report["observation"]["to"]["operationId"]=="experiment:alternative",report
    policy=evaluated["policyReview"]
    assert policy["counts"]["evaluated"]==1 and policy["reviewCandidate"] is None,policy
    assert [r["outcome"] for r in policy["reports"][0]["results"]]==["incorrect","incorrect","abstained"],policy
    assert policy["policies"][2]["paired"]["avoidedIncorrect"]==1 and policy["activePolicyId"]=="baseline/1",policy
    panel=page.locator("#vivo-ai-accounts")
    panel.get_by_role("button",name="Refresh saved tasks").click()
    idle()
    panel.get_by_role("combobox",name="Saved task in this world and branch").select_option(future["taskId"])
    experiment_text=panel.locator("#vivoMissionExperiment").inner_text()
    assert "Primary outcome: incorrect" in experiment_text and "Alternative: root / portal · supported" in experiment_text,experiment_text
    policy_text=panel.locator("#vivoMissionPolicyReview").inner_text()
    assert "baseline/1 · 0 correct · 1 incorrect" in policy_text and "selective/1 · 0 correct · 0 incorrect · 1 abstained" in policy_text,policy_text
    assert "insufficient-evaluated-trials" in policy_text,policy_text
    enter_local(page,route,forecast_world)
    open_agent_panel(page, advanced=True)
    final_state=page.evaluate("()=>window.VivaPhoneAgentAdmin.taskAccess.inspect()")
    assert final_state["tasks"]==evaluated["tasks"] and final_state["experiments"]==evaluated["experiments"],final_state
    assert final_state["attachments"]==[] and final_state["missionRecallGrants"]==[],final_state
    assert final_state["policyReview"]==evaluated["policyReview"],final_state
    return {"rootDiagnosed":True,"reopened":True,"replacementRecommended":True,"originalReceiptPreserved":True,
            "dependentBlockedUntilCompletion":True,"reload":True,"autoGrant":False,"nativeOperations":11,
            "collectiveExperiencePreserved":True,"originalSourceCredited":True,"scopedAgentExperience":True,
            "exactNeuralRecall":True,"grantNotRestored":True,"crossMissionReuse":True,
            "multiHopAssociation":True,"unsharedPathRejected":True,"causalClaim":False,
            "historicalForecast":True,"sparseEvidenceAbstained":True,"calibratedProbability":False,"stationaryForecastFixture":True,"forecastReload":True,"prospectiveExperiment":True,"incorrectForecastPreserved":True,"experimentReload":True,"pairedPolicyTrial":True,"selectiveAbstention":True,"noPolicyPromotion":True}


def main(base):
    route=base.rstrip("/")+"/services/vivo/web/phone/"
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True,executable_path=shutil.which("chromium") or shutil.which("chromium-browser"),args=["--no-sandbox","--disable-gpu"])
        result={}
        for label,viewport in [("desktop",{"width":1000,"height":900}),("mobile",{"width":390,"height":844})]:
            context=browser.new_context(viewport=viewport)
            page=context.new_page();page.set_default_timeout(15000);errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            result[label]=exercise(page,route,label)
            assert not errors,errors
            context.close()
        browser.close()
    print(json.dumps(result))


if __name__=="__main__":
    main(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:9897/")

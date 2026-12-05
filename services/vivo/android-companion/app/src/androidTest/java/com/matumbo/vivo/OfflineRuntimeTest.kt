package com.matumbo.vivo

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.webkit.WebView
import android.view.MotionEvent
import android.view.InputDevice
import android.view.accessibility.AccessibilityNodeInfo
import android.os.SystemClock
import android.util.Log
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.FileOutputStream
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Actual Android WebView, worker, IndexedDB and original runtime. No fake engine. */
@RunWith(AndroidJUnit4::class)
class OfflineRuntimeTest {
    private fun js(scenario: ActivityScenario<MainActivity>, source: String): String {
        val latch = CountDownLatch(1); var result = "null"
        scenario.onActivity { activity -> activity.findViewById<WebView>(R.id.vivo_web).evaluateJavascript(source) { value -> result = value; latch.countDown() } }
        assertTrue("WebView callback timed out", latch.await(30, TimeUnit.SECONDS))
        return result
    }
    private fun waitFor(scenario: ActivityScenario<MainActivity>, label: String, expression: String, seconds: Long = 45) {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
        while (System.nanoTime() < end) {
            if (js(scenario, "Boolean($expression)") == "true") return
            Thread.sleep(150)
        }
        fail("$label: " + js(scenario, "JSON.stringify({title:document.title,body:document.body.innerText.slice(0,1800),error:window.__androidTestError})"))
    }
    private fun enter(scenario: ActivityScenario<MainActivity>, dimension: Int = 4) {
        waitFor(scenario, "Canonical bundled page", "document.getElementById('enterPhoneLocal')")
        js(scenario, "document.getElementById('createD').value='$dimension';document.getElementById('enterPhoneLocal').click();true")
        waitFor(scenario, "Native worker ready", "window.VivaPhoneEngine?.active")
    }
    private fun snapshot(scenario: ActivityScenario<MainActivity>): JSONObject {
        // Observe the accepted envelope that the real worker already published.
        // VivaPhoneEngine.snapshot() also renders; an instrumentation read must
        // not add another full render to an active software-rendered solver.
        waitFor(scenario, "Published worker snapshot", "window.VivaPhoneEngine?.publishedSnapshot()?.snapshot")
        return json(scenario, "(()=>{const v=window.VivaPhoneEngine.publishedSnapshot(),root=v.snapshot.spaces.root;return {snapshot:{worldId:v.snapshot.worldId,acceptedSequence:v.snapshot.acceptedSequence,spaces:{root:{dimension:root.dimension,entities:Object.fromEntries(Object.entries(root.entities).map(([k,e])=>[k,{q:e.q,revision:e.revision}]))}}},currentEyeId:v.currentEyeId,branchId:v.branchId,persistence:v.persistence};})()")
    }
    private fun json(scenario: ActivityScenario<MainActivity>, expression: String): JSONObject {
        val encoded = js(scenario, "JSON.stringify($expression)")
        return JSONObject(org.json.JSONTokener(encoded).nextValue() as String)
    }
    private fun capture(name: String) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        // Gradle copies this directory before uninstalling the tested APK.
        // App-specific external files disappear before a later `adb pull`.
        val output = InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")
        val directory = if (output.isNullOrBlank()) File(context.getExternalFilesDir(null), "android-evidence") else File(output, "phone-ui")
        assertTrue("Screenshot output directory", directory.isDirectory || directory.mkdirs())
        val image = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        if (image != null) FileOutputStream(File(directory, "$name.png")).use { image.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    }
    private fun awaitNativeTouchWindow(s: ActivityScenario<MainActivity>) {
        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        val deadline = SystemClock.uptimeMillis() + 5000
        var dismissedLauncher = false
        var activePackage = "unavailable"
        while (SystemClock.uptimeMillis() < deadline) {
            val root = automation.rootInActiveWindow
            activePackage = root?.packageName?.toString() ?: "unavailable"
            // The hosted emulator can show this unrelated system ANR over a
            // healthy WebView. DOM hit-testing cannot see native modal windows.
            // Recover this exact launcher dialog once; never dismiss an app ANR.
            val launcherAnr = activePackage == "android" && root != null &&
                root.findAccessibilityNodeInfosByText("Pixel Launcher").any {
                    it.text?.toString()?.replace("’", "'") == "Pixel Launcher isn't responding"
                }
            if (launcherAnr && !dismissedLauncher) {
                capture("native-touch-launcher-interruption")
                val close = root!!.findAccessibilityNodeInfosByText("Close app")
                    .firstOrNull { it.text?.toString() == "Close app" && it.isEnabled && it.isClickable }
                assertNotNull("Known emulator launcher dialog has a Close app action", close)
                assertTrue("Dismiss only the unrelated Pixel Launcher ANR", close!!.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                Log.w("VivoAndroidTest", "Recovered one Pixel Launcher ANR before physical input; screenshot retained")
                dismissedLauncher = true
            } else {
                var focused = false
                s.onActivity { focused = it.hasWindowFocus() }
                if (focused && activePackage == "com.matumbo.vivo") return
            }
            SystemClock.sleep(100)
        }
        capture("native-touch-blocked-window")
        fail("Physical input blocked by native Android window: $activePackage; launcher recovery attempted: $dismissedLauncher")
    }
    private fun tapElement(s: ActivityScenario<MainActivity>, id: String) {
        awaitNativeTouchWindow(s)
        // Place the control inside its real scrolling sheet, not just a nonzero rect.
        js(s, "document.getElementById('$id').scrollIntoView({block:'center',inline:'center',behavior:'instant'});true")
        waitFor(s, "Touch target is unobscured", "(()=>{const e=document.getElementById('$id'),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return x>0&&y>0&&x<innerWidth&&y<innerHeight&&e.contains(document.elementFromPoint(x,y));})()")
        val encoded = js(s, "JSON.stringify((()=>{const r=document.getElementById('$id').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,width:innerWidth}})())")
        val point = JSONObject(org.json.JSONTokener(encoded).nextValue() as String)
        var x=0f; var y=0f
        s.onActivity { a ->
            val view=a.findViewById<WebView>(R.id.vivo_web);val position=IntArray(2);view.getLocationOnScreen(position)
            val scale=view.width/point.getDouble("width")
            x=(position[0]+point.getDouble("x")*scale).toFloat();y=(position[1]+point.getDouble("y")*scale).toFloat()
        }
        awaitNativeTouchWindow(s)
        capture("native-touch-ready-target")
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        val downTime=SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)) {
            if (action == MotionEvent.ACTION_UP) SystemClock.sleep(80)
            val event=MotionEvent.obtain(downTime,SystemClock.uptimeMillis(),action,x,y,0)
            event.source=InputDevice.SOURCE_TOUCHSCREEN
            try { assertTrue("Android touchscreen injection",automation.injectInputEvent(event,true)) }
            finally { event.recycle() }
        }
    }
    @Test fun offlineColdStartLoadsOriginalRuntimeWithoutFilePicker() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            enter(s)
            assertEquals("true", js(s, "location.origin==='https://carltheghost.github.io'"))
            assertEquals("true", js(s, "location.pathname.endsWith('/phone/field-lab.html')"))
            assertEquals("true", js(s, "!!window.VivaPhoneEngine.active && !document.body.innerText.includes('Choose original Field Lab')"))
            assertEquals("saved", snapshot(s).getJSONObject("persistence").getString("state"))
            capture("offline-world")
        }
    }
    @Test fun originalWorldAndEyeSurviveActivityRecreationWithEleventhAxisEdit() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            waitFor(s, "Entry ready", "document.getElementById('enterPhoneLocal')")
            // Isolated test world inside the emulator's test installation only.
            js(s, "localStorage.setItem('vivo.phone.worldId','android.test.'+crypto.randomUUID());true")
            enter(s, 11)
            val before = snapshot(s)
            assertEquals(11, before.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root").getInt("dimension"))
            val worldId = before.getJSONObject("snapshot").getString("worldId")
            val eye = before.getString("currentEyeId")
            val old = before.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root").getJSONObject("entities").getJSONObject("relic").getJSONArray("q").getDouble(10)
            // The solver legitimately moves the object after acceptance. Capture
            // the edit event itself, before any material-step event, to check
            // the exact delta without asserting that simulation time freezes.
            js(s, """
                window.__editDone=false;window.__acceptedEdit=null;window.__androidTestError=null;
                const operationId='android:retained-eleventh-axis';
                const accepted=event=>{
                    const v=event.detail?.state;
                    if(event.detail?.reason!=='object-provisional'||!v?.snapshot.localOperationResults.some(r=>r.operationId===operationId))return;
                    window.__acceptedEdit={q:[...v.snapshot.spaces.root.entities.relic.q],acceptedSequence:v.snapshot.acceptedSequence};
                    window.removeEventListener('vivo:phone-statechange',accepted);
                };
                window.addEventListener('vivo:phone-statechange',accepted);
                window.VivaPhoneEngine.applyLocalEdit('relic',Array.from({length:11},(_,i)=>i===10?.25:0),{operationId})
                    .then(()=>window.__editDone=true).catch(e=>window.__androidTestError=String(e));true
            """.trimIndent())
            waitFor(s, "Accepted and persisted edit", "(window.__editDone && window.__acceptedEdit) || window.__androidTestError")
            assertEquals("null", js(s, "window.__androidTestError"))
            val accepted = json(s, "window.__acceptedEdit")
            assertEquals(old + .25, accepted.getJSONArray("q").getDouble(10), 1e-8)
            s.recreate()
            waitFor(s, "Recreated entry ready", "document.getElementById('enterPhoneLocal')")
            // Read the durable checkpoint before a new worker starts. This
            // includes any legitimate physics steps saved before destruction.
            js(s, """
                window.__retained=null;window.__androidTestError=null;
                // evaluateJavascript has an opaque script URL in WebView. Resolve
                // this observation module against the actual bundled document.
                import(new URL('./storage.mjs',document.baseURI).href).then(async ({IndexedDbWorldStore})=>{
                    const store=new IndexedDbWorldStore();
                    try {
                        const v=await store.load(localStorage.getItem('vivo.phone.worldId'));
                        if(!v)throw new Error('Retained world is missing from IndexedDB');
                        window.__retained={worldId:v.snapshot.worldId,currentEyeId:v.currentEyeId,branchId:v.branchId,
                            acceptedSequence:v.snapshot.acceptedSequence,q:v.snapshot.spaces.root.entities.relic.q,
                            operation:v.snapshot.localOperationResults.find(r=>r.operationId==='android:retained-eleventh-axis')};
                    } finally {store.close();}
                }).catch(e=>window.__androidTestError=String(e));true
            """.trimIndent())
            waitFor(s, "Retained IndexedDB checkpoint", "window.__retained || window.__androidTestError")
            assertEquals("null", js(s, "window.__androidTestError"))
            val retained = json(s, "window.__retained")
            assertEquals(worldId, retained.getString("worldId"))
            assertEquals(eye, retained.getString("currentEyeId"))
            assertEquals(before.getString("branchId"), retained.getString("branchId"))
            assertEquals("android:retained-eleventh-axis", retained.getJSONObject("operation").getString("operationId"))
            assertTrue("Durable state includes the accepted edit", retained.getLong("acceptedSequence") >= accepted.getLong("acceptedSequence"))
            enter(s)
            val after = snapshot(s)
            assertEquals(worldId, after.getJSONObject("snapshot").getString("worldId"))
            assertEquals(eye, after.getString("currentEyeId"))
            assertEquals(before.getString("branchId"), after.getString("branchId"))
            val restoredRoot = after.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root")
            assertEquals(11, restoredRoot.getInt("dimension"))
            val restoredQ = restoredRoot.getJSONObject("entities").getJSONObject("relic").getJSONArray("q")
            assertEquals(11, restoredQ.length())
            for (axis in 0 until 11) assertEquals("Retained axis ${axis + 1}", retained.getJSONArray("q").getDouble(axis), restoredQ.getDouble(axis), 1e-8)
            assertTrue("Eleventh-axis edit remains in the restored world", restoredQ.getDouble(10) > old + .01)
            capture("retained-eleventh-axis")
        }
    }
    @Test fun nativeAndroidTapRunsExistingObjectMovementControl() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            enter(s)
            val before=snapshot(s)
            val old=before.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root").getJSONObject("entities").getJSONObject("relic").getJSONArray("q").getDouble(3)
            js(s, "window.VivaPhoneEngine.select('relic');document.querySelector('[data-panel=move]').click();document.getElementById('moveAxis').value='3';true")
            waitFor(s,"Movement control visible","document.getElementById('axisPlus').getBoundingClientRect().width>0")
            capture("native-touch-target")
            tapElement(s,"axisPlus")
            // Poll accepted state already published by the real worker. Repeated full
            // snapshot/render requests can overwhelm a software-rendered emulator.
            waitFor(s,"Native touch published an accepted fourth-axis object edit",
                "(window.VivaPhoneEngine.publishedSnapshot()?.snapshot?.spaces?.root?.entities?.relic?.q?.[3] ?? $old) > ${old + .01}")
            val after=snapshot(s)
            val entity=after.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root").getJSONObject("entities").getJSONObject("relic")
            assertTrue("Native touch produced an accepted fourth-axis object edit", entity.getJSONArray("q").getDouble(3)>old+.01)
            assertTrue("Accepted edit advances object revision",entity.getInt("revision")>before.getJSONObject("snapshot").getJSONObject("spaces").getJSONObject("root").getJSONObject("entities").getJSONObject("relic").getInt("revision"))
            capture("native-touch-movement")
        }
    }
    @Test fun noCameraPermissionOrNativeGrantsAreAddedOnStartup() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            enter(s)
            val context = ApplicationProvider.getApplicationContext<Context>()
            assertNotEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(Manifest.permission.CAMERA))
            assertTrue(CapabilityBroker(context).requestedGrants().isEmpty())
            assertEquals("true", js(s, "typeof window.VivoPhone==='object' && !document.querySelector('video')?.srcObject"))
        }
    }
    @Test fun missingDocumentDisplaysRecoveryWithoutClearingSavedWorld() {
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            enter(s); val before = snapshot(s).getJSONObject("snapshot").getString("worldId")
            s.onActivity { it.findViewById<WebView>(R.id.vivo_web).loadUrl("https://carltheghost.github.io${NavigationPolicy.PREFIX}not-shipped.html") }
            Thread.sleep(1000)
            s.onActivity { a ->
                assertNotNull(a.findViewById<android.view.View>(R.id.vivo_recovery))
                (a.findViewById<android.widget.LinearLayout>(R.id.vivo_recovery)).getChildAt(2).performClick()
            }
            enter(s)
            assertEquals(before, snapshot(s).getJSONObject("snapshot").getString("worldId"))
        }
    }
    @Test fun packagedManifestMatchesEntryAndListsRuntimeAssets() {
        val c = ApplicationProvider.getApplicationContext<Context>()
        val manifest = JSONObject(c.assets.open("vivo/android-bundle.json").bufferedReader().use { it.readText() })
        assertEquals("phone/field-lab.html", manifest.getString("entry"))
        assertTrue(manifest.getJSONArray("files").length() >= 80)
        for (file in listOf("phone/engine-worker.mjs", "phone/storage.mjs", "phone/index.html")) {
            assertTrue(c.assets.open("vivo/$file").use { it.read() } >= 0)
        }
    }
}

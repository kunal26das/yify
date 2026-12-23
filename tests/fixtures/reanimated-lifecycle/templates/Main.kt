import com.swmansion.reanimated.*
import com.swmansion.reanimated.nativeProxy.EventHandler
import com.swmansion.worklets.runloop.*
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.ReactChoreographer
import com.facebook.react.uimanager.events.*
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicInteger
import java.lang.management.ManagementFactory
fun waitBlocked(thread:Thread) { val until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5); while(thread.state!=Thread.State.BLOCKED && System.nanoTime()<until) Thread.yield(); check(thread.state==Thread.State.BLOCKED) { "Thread did not block: "+thread.state } }
fun main(args:Array<String>) {
 Thread.setDefaultUncaughtExceptionHandler { _, error -> error.printStackTrace(); kotlin.system.exitProcess(1) }
 val mode=args.single(); val frames=PlatformFrames(); ReactChoreographer.initialize(frames)
 val context=ReactApplicationContext(); val nodes=NodesManager(context); val native=nodes.getNativeProxy()!!
 val queue=AnimationFrameQueue(context); queue.resume(); frames.tick(); check(frames.pending()==0); val choreographer=ReactChoreographer.getInstance()
 val callbacks=AtomicInteger(); val events=AtomicInteger()
 nodes.registerEventHandler(object:EventHandler() { override fun receiveEvent(a:Int,b:Int,c:String,d:Boolean,e:Int,f:WritableMap?,g:Int) { events.incrementAndGet() }; override fun handle(eventName:String,targetTag:Int,params:WritableMap?,isInsideEventDispatch:Boolean) { events.incrementAndGet() } })
 fun post() { nodes.postOnAnimation(object:NodesManager.OnAnimationFrame { override fun onAnimationFrame(t:Double) { callbacks.incrementAndGet() } }) }
 if(mode=="upstream-disposed") {
  native.requestRender(AnimationFrameCallback { callbacks.incrementAndGet() }); native.invalidate()
  native.performOperations(); native.performNonLayoutOperations(); check(!native.isAnyHandlerWaitingForEvent("onTransitionProgress",1)); frames.tick()
  check(native.operationCount()==0 && callbacks.get()==0 && frames.pending()==0 && HarnessControl.resetCount.get()==1)
  println("PASS upstream native guard rejects operations, event queries and queued rendering after disposal"); return
 }
 if(mode=="upstream-inflight") {
  HarnessControl.pauseAfterReset=true
  lateinit var invalidator:Thread
  HarnessControl.beforeNativeOperation={
   invalidator=Thread({ native.invalidate() },"upstream-native-invalidation"); invalidator.isDaemon=true; invalidator.start()
   val flag=native.javaClass.getDeclaredField("mInvalidated"); flag.isAccessible=true
   val invalidated=flag.get(native) as java.util.concurrent.atomic.AtomicBoolean
   val until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5); while(!invalidated.get() && System.nanoTime()<until) Thread.yield()
   check(invalidated.get()); check(!HarnessControl.reset.await(100,TimeUnit.MILLISECONDS)); HarnessControl.beforeNativeOperation=null
  }
  native.performOperations(); check(HarnessControl.reset.await(5,TimeUnit.SECONDS)); check(native.operationCount()==1)
  HarnessControl.release.countDown(); invalidator.join(5000); check(!invalidator.isAlive)
  println("PASS upstream write lock waits for an admitted native reader before reset"); return
 }
 if(mode=="upstream-trylock") {
  HarnessControl.pauseAfterReset=true
  val invalidator=Thread({ native.invalidate() },"upstream-native-writer"); invalidator.isDaemon=true; invalidator.start(); check(HarnessControl.reset.await(5,TimeUnit.SECONDS))
  native.requestRender(AnimationFrameCallback { callbacks.incrementAndGet() })
  val started=System.nanoTime(); native.performOperations(); native.performNonLayoutOperations(); check(!native.isAnyHandlerWaitingForEvent("onTransitionProgress",1)); frames.tick()
  check(System.nanoTime()-started<TimeUnit.SECONDS.toNanos(2)); check(native.operationCount()==0 && callbacks.get()==0)
  HarnessControl.release.countDown(); invalidator.join(5000); check(!invalidator.isAlive)
  println("PASS upstream guard skips native calls and rendering while teardown holds its write lock"); return
 }
 if(mode=="lock-order" || mode=="cancel-lock-order") {
  val workerDone=CountDownLatch(1); val tested=CountDownLatch(1)
  lateinit var worker:Thread
  choreographer.postFrameCallback(ReactChoreographer.CallbackType.PERF_MARKERS,android.view.Choreographer.FrameCallback {
   HarnessControl.pauseQuery=mode=="lock-order"
   worker=Thread({ if(mode=="lock-order") nodes.onEventDispatch(Event<Any>()) else nodes.invalidate(); workerDone.countDown() },"background-native-lifecycle")
   worker.isDaemon=true; worker.start()
   if(mode=="lock-order") { check(HarnessControl.queryEntered.await(5,TimeUnit.SECONDS)); HarnessControl.releaseQuery.countDown() }
   waitBlocked(worker); tested.countDown()
  })
  if(mode=="lock-order") queue.requestAnimationFrame(AnimationFrameCallback { nodes.performOperations() }) else post()
  val ui=Thread({ UiThreadUtil.ui=Thread.currentThread(); frames.tick() },"UI-real-choreographer")
  ui.isDaemon=true; ui.start(); check(tested.await(5,TimeUnit.SECONDS))
  ui.join(5000)
  val deadlocks=ManagementFactory.getThreadMXBean().findDeadlockedThreads()
  if(deadlocks!=null) { println("DEADLOCK real ReactChoreographer holds callbackQueues while waiting for Nodes lifecycle monitor; "+deadlocks.joinToString()); return }
  check(!ui.isAlive); check(workerDone.await(5,TimeUnit.SECONDS)); println("PASS "+mode+" completes with real lock-held callback dispatch"); return
 }
 if(mode=="late-schedule") {
  val field=choreographer.javaClass.getDeclaredField("callbackQueues"); field.isAccessible=true; val actualQueues=field.get(choreographer)
  lateinit var worker:Thread
  synchronized(actualQueues) {
   worker=Thread({ nodes.onEventDispatch(Event<Any>()) },"late-frame-scheduler"); worker.isDaemon=true; worker.start(); waitBlocked(worker)
   nodes.invalidate()
  }
  worker.join(5000); check(!worker.isAlive); check(frames.pending()==0); frames.tick(); check(native.operationCount()==0)
  println("PASS delayed background post cancels its own callback after disposal"); return
 }
 if(mode!="draw-pass") post()
 if(mode=="duplicate") { nodes.invalidate(); nodes.invalidate(); nodes.onHostPause(); nodes.onHostResume(); nodes.onHostPause(); nodes.onHostResume(); nodes.postOnAnimation(object:NodesManager.OnAnimationFrame { override fun onAnimationFrame(t:Double) { error("retired callback ran") } }); frames.tick(); check(HarnessControl.resetCount.get()==1); check(frames.pending()==0); println("PASS duplicate invalidation resets native once and rejects new frames"); return }
 if(mode=="active") { frames.tick(); check(native.operationCount()==1); check(callbacks.get()==1); nodes.onEventDispatch(Event<Any>()); check(events.get()==1); println("PASS active frame and event reach native operations"); return }
 if(mode=="draw-pass") {
  DrawPassObserver.inDrawPass=true; nodes.performOperationsRespectingDrawPass(); check(native.operationTypes()==1 && native.operationCount()==0 && DrawPassObserver.drawRequests==1 && frames.pending()>0)
  DrawPassObserver.preDraw(); check(native.operationTypes()==1001 && native.operationCount()==1); DrawPassObserver.preDraw(); check(native.operationTypes()==1001)
  DrawPassObserver.inDrawPass=false; frames.tick(); check(native.operationTypes()==2001 && frames.pending()==0)
  DrawPassObserver.inDrawPass=true; nodes.performOperationsRespectingDrawPass(); check(native.operationTypes()==2002 && DrawPassObserver.drawRequests==2)
  DrawPassObserver.inDrawPass=false; frames.tick(); check(native.operationTypes()==3002 && frames.pending()==0); DrawPassObserver.preDraw(); check(native.operationTypes()==3002)
  nodes.invalidate(); val before=DrawPassObserver.initializations; nodes.performOperationsRespectingDrawPass(); nodes.deferLayoutOperations(); DrawPassObserver.preDraw()
  check(DrawPassObserver.initializations==before && DrawPassObserver.drawRequests==2 && native.operationTypes()==3002)
  println("PASS draw-pass flushes non-layout immediately and layout before the next draw or on the next frame; disposed observer stays detached"); return
 }
 if(mode=="active-background") { val worker=Thread { nodes.onEventDispatch(Event<Any>()) }; worker.start(); worker.join(); frames.tick(); check(callbacks.get()==1); check(events.get()==1); check(native.operationCount()==1); println("PASS active background event reaches the UI handler and native operations"); return }
 if(mode=="reentrant") { var entered=false; HarnessControl.beforeNativeOperation={ if(!entered) { entered=true; post(); native.deferLayoutOperations(); nodes.performOperationsRespectingDrawPass() } }; frames.tick(); HarnessControl.beforeNativeOperation=null; frames.tick(); check(callbacks.get()==2 && DrawPassObserver.drawRequests==1); println("PASS synchronous native callback reenters Nodes lifecycle gate"); return }
 if(mode=="pause-resume") { nodes.onHostPause(); frames.tick(); check(callbacks.get()==0); nodes.onHostResume(); frames.tick(); check(callbacks.get()==1); println("PASS healthy pause and resume"); return }
 if(mode=="completed") { nodes.invalidate(); frames.tick(); check(native.operationCount()==0); check(callbacks.get()==0 && events.get()==0 && frames.pending()==0); println("PASS completed invalidation drops NodesManager native call; callbacks="+callbacks.get()); return }
 if(mode=="queued-event") { val worker=Thread { nodes.onEventDispatch(Event<Any>()) }; worker.start(); worker.join(); nodes.invalidate(); frames.tick(); check(callbacks.get()==0 && events.get()==0 && frames.pending()==0); println("QUEUED callbacks="+callbacks.get()+" events="+events.get()+" pending="+frames.pending()); return }
 if(mode=="inflight") {
  HarnessControl.pauseAfterReset=true
  lateinit var invalidator:Thread
  HarnessControl.beforeNativeOperation={ invalidator=Thread({ nodes.invalidate() },"invalidation-during-operation"); invalidator.isDaemon=true; invalidator.start(); waitBlocked(invalidator); check(HarnessControl.reset.count==1L); HarnessControl.beforeNativeOperation=null }
  frames.tick(); check(HarnessControl.reset.await(5,TimeUnit.SECONDS)); check(native.operationCount()==1); HarnessControl.release.countDown(); invalidator.join(5000); check(!invalidator.isAlive); println("PASS already-running native operation completes before reset"); return
 }
 if(mode=="paused" || mode=="event-window") nodes.onHostPause()
 if(mode=="queue-stopped") { queue.requestAnimationFrame(AnimationFrameCallback { error("Invalidated Worklets callback ran") }); queue.invalidate() }
 if(mode=="worklets-only") { nodes.onHostPause(); queue.requestAnimationFrame(AnimationFrameCallback { nodes.performOperations() }); queue.invalidate() }
 HarnessControl.pauseAfterReset=true
 val invalidator=Thread({ nodes.invalidate() },"ReactHost-background"); invalidator.isDaemon=true; invalidator.start()
 check(HarnessControl.reset.await(10,TimeUnit.SECONDS))
 println("Native module reset; testing "+mode)
 when(mode) {
  "event-window" -> nodes.onEventDispatch(Event<Any>())
  "query-window" -> { val worker=Thread { nodes.onEventDispatch(Event<Any>()) }; worker.start(); worker.join(5000); check(!worker.isAlive) }
  "direct-window" -> { nodes.performOperations(); nodes.deferLayoutOperations(); DrawPassObserver.preDraw(); DrawPassObserver.inDrawPass=true; nodes.performOperationsRespectingDrawPass(); DrawPassObserver.inDrawPass=false; nodes.performOperationsRespectingDrawPass() }
  "arriving-frame" -> { post(); frames.tick() }
  else -> frames.tick()
 }
 HarnessControl.release.countDown(); invalidator.join(10000); check(!invalidator.isAlive)
 check(native.operationCount()==0)
 if(FixtureVariant.baseline) {
  val expectedCallbacks=when(mode) { "event-window", "query-window", "direct-window" -> 0; "arriving-frame" -> 2; else -> 1 }
  check(callbacks.get()==expectedCallbacks)
  check(events.get()==if(mode=="event-window") 1 else 0)
  check(frames.pending()==if(mode=="query-window" || mode=="direct-window") 1 else 0)
  check(DrawPassObserver.drawRequests==if(mode=="direct-window") 1 else 0)
  println("PASS upstream prevents native calls while unpatched Nodes retains callbacks during "+mode+"; callbacks="+callbacks.get()+" events="+events.get()+" pending="+frames.pending())
 } else {
  check(callbacks.get()==0 && events.get()==0 && frames.pending()==0 && DrawPassObserver.drawRequests==0)
  println("PASS no native operation during "+mode+"; callbacks="+callbacks.get()+" events="+events.get()+" pending="+frames.pending())
 }
}

package com.swmansion.reanimated
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.events.Event
object BuildConfig { const val REANIMATED_PROFILING=false }
class DrawPassObserver(context:ReactApplicationContext,val onBeforeDrawPass:()->Unit) { companion object { var inDrawPass=false; var initializations=0; var drawRequests=0; lateinit var current:DrawPassObserver; fun preDraw() { current.onBeforeDrawPass() } }; init { current=this }; fun initialize() { initializations++ }; fun invalidate() {}; fun isInDrawPass()=inDrawPass; fun requestDrawPass() { drawRequests++ } }
class CopiedEvent(event:Event<*>) { val surfaceId=0; val targetTag=0; val eventName=""; val canCoalesceEvent=false; val customCoalesceKey=0; val payload:WritableMap?=null; val category=0 }

"""Capture failed browser proofs before Playwright disposes the live page."""
from contextlib import contextmanager
import json


@contextmanager
def browser_failure_evidence(report, output, get_page, *, selectors, errors=lambda: []):
    try:
        yield
    except Exception as error:
        report['failure'] = str(error)
        report['pageErrors'] = list(errors())
        page = get_page()
        if page is None or page.is_closed():
            report['diagnosticError'] = 'No live page remained at failure.'
        else:
            try:
                report['diagnostics'] = page.evaluate('''selectors=>{
                  const describe=element=>{
                    if(!element)return null;
                    const style=getComputedStyle(element),rect=element.getBoundingClientRect();
                    return {tag:element.tagName,id:element.id,class:element.className,
                      hidden:element.hidden,ariaHidden:element.getAttribute('aria-hidden'),
                      expanded:element.getAttribute('aria-expanded'),pressed:element.getAttribute('aria-pressed'),
                      open:element.open,disabled:element.disabled,
                      display:style.display,visibility:style.visibility,opacity:style.opacity,
                      contentVisibility:style.contentVisibility,pointerEvents:style.pointerEvents,
                      overflow:style.overflow,clipPath:style.clipPath,zIndex:style.zIndex,
                      transform:style.transform,scrollLeft:element.scrollLeft,scrollTop:element.scrollTop,
                      clientWidth:element.clientWidth,clientHeight:element.clientHeight,
                      scrollWidth:element.scrollWidth,scrollHeight:element.scrollHeight,
                      centerHit:document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.id??null,
                      rect:rect.toJSON(),
                      summary:element.tagName==='DETAILS'?element.querySelector(':scope > summary')?.textContent:null};
                  };
                  return {url:location.href,runtime:window.__MATUMBO_RUNTIME__?.getState?.(),
                    selectedId:window.__TUMBO_REALITY_ASSEMBLY__?.getSnapshot?.().selectedId,
                    focus:describe(document.activeElement),
                    viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth},
                    elements:selectors.map(selector=>({selector,matches:[...document.querySelectorAll(selector)].slice(0,24).map(element=>{
                      const ancestors=[];let parent=element.parentElement;
                      while(parent&&ancestors.length<12){ancestors.push(describe(parent));parent=parent.parentElement;}
                      return {...describe(element),ancestors};
                    })}))};
                }''', selectors)
            except Exception as diagnostic_error:
                report['diagnosticError'] = str(diagnostic_error)
            try:
                (output / 'failure-dom.html').write_text(page.content(), encoding='utf8')
                report['failureDOM'] = 'failure-dom.html'
            except Exception as dom_error:
                report['domCaptureError'] = str(dom_error)
            try:
                page.screenshot(path=str(output / 'failure.png'), timeout=5000)
                report['failureScreenshot'] = 'failure.png'
            except Exception as screenshot_error:
                report['screenshotError'] = str(screenshot_error)
        (output / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf8')
        raise

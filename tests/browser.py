from pathlib import Path
import argparse
import json
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("path", type=Path, nargs="?", default=Path("dist/PhaseParcel.html"))
parser.add_argument("--channel")
parser.add_argument("--screens", type=Path)
args = parser.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel)
    page = browser.new_page(offline=True, viewport={"width": 1400, "height": 950})
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda req: errors.append(req.url) if req.url.startswith("http") else None)
    page.goto(args.path.resolve().as_uri())
    loc = page.locator
    loc("#regions .row").first.wait_for(timeout=30000)
    for width in (1400, 1024, 820, 320, 390):
        page.set_viewport_size({"width":width, "height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        if args.screens and width in (1400,390):
            args.screens.mkdir(exist_ok=True, parents=True)
            img = "preview.png" if width == 1400 else "mobile.png"
            page.screenshot(path=args.screens / img, full_page=True)
    import io
    import wave
    import array
    import math
    assert loc("#regions .row").count()==5
    loc("#regions .row button").nth(1).click()
    assert loc("#loop").is_checked()
    loc("#play").click()
    page.wait_for_function("playing && position()>3.20")
    loc("[data-mode=after]").click()
    assert page.evaluate("playing && mode==='after'")
    loc("[data-mode=patch]").click()
    loc("#play").click()
    assert not page.evaluate("playing")
    loc("#regions input").nth(0).uncheck()
    page.wait_for_function("!busy && checked.length===4")
    loc("#toggle").click()
    page.wait_for_function("!busy && !checked.length")
    assert page.evaluate("mix.patch.every(x=>x===0)")
    loc("#gate").select_option("-56")
    loc("#threshold").select_option("9")
    page.wait_for_function("!busy && checked.length>0")
    for selector in ("#mix","#stem","#dry","#report"):
        with page.expect_download() as dl:
            loc(selector).click()
        content=dl.value.path().read_bytes()
        if selector=="#report":
            assert json.loads(content)["loss"]==9
        else:
            with wave.open(io.BytesIO(content)) as w:
                assert w.getnchannels()==1 and w.getframerate()==48000 and w.getnframes()==576000
    def upload(channels):
        data=io.BytesIO()
        with wave.open(data,"wb") as w:
            w.setparams((channels,2,44100,0,"NONE","NONE"))
            signal=array.array("h")
            for i in range(44100):
                v=int(5600*math.sin(i*.09))
                signal.extend([v,-v][:channels])
            w.writeframes(signal.tobytes())
        loc("#file").set_input_files({"name":"tone.wav","mimeType":"audio/wav","buffer":data.getvalue()})
    upload(2)
    page.wait_for_function("!busy && data.name==='tone.wav'")
    assert page.evaluate("mix.summary.some(q=>q.before< -60 && q.after> -6)")
    assert abs(page.evaluate("data.left.length")-48000)<3
    upload(1)
    page.wait_for_function("!busy && document.getElementById('status').textContent.length>0")
    assert loc("#track").text_content()=="tone.wav"
    assert not errors, errors
    browser.close()
    print("PASS offline desktop, mobile, interactions and exports")

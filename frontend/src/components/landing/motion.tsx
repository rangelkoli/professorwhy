"use client"

import { useEffect } from "react"

// Adds .in to each [data-reveal] element the first time it scrolls into view (the CSS does the rest),
// and tells the hero scene how far the page has scrolled and where the mouse is, so its layers can shift by depth.
export function Motion() {
  useEffect(() => {
    const seen = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return
      entry.target.classList.add("in")
      seen.unobserve(entry.target)
    }), { rootMargin: "0px 0px -15% 0px" })
    document.querySelectorAll("[data-reveal]").forEach(el => seen.observe(el))

    const scene = document.querySelector<HTMLElement>(".scene")
    if (!scene) {
      seen.disconnect()
      return
    }
    let frame = 0
    let pageScroll = scrollY
    let scrollYValue = -1
    let pointerX = 0
    let pointerY = 0
    const paint = () => {
      frame = 0
      if (scrollYValue >= 0) {
        scene.style.setProperty("--scroll", String(scrollYValue))
        scrollYValue = -1
      }
      scene.style.setProperty("--px", String(pointerX))
      scene.style.setProperty("--py", String(pointerY))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const onScroll = () => {
      pageScroll = scrollY
      if (pageScroll > 1400) return
      scrollYValue = pageScroll
      schedule()
    }
    // --px and --py run from -0.5 at the left and top edges of the window to 0.5 at the right and bottom.
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || pageScroll > 1400) return
      pointerX = event.clientX / innerWidth - .5
      pointerY = event.clientY / innerHeight - .5
      schedule()
    }
    addEventListener("scroll", onScroll, { passive: true })
    addEventListener("pointermove", onPointer, { passive: true })
    return () => {
      seen.disconnect()
      cancelAnimationFrame(frame)
      removeEventListener("scroll", onScroll)
      removeEventListener("pointermove", onPointer)
    }
  }, [])
  return null
}

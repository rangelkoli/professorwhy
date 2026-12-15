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
    const onScroll = () => scrollY < 1400 && scene.style.setProperty("--scroll", String(scrollY))
    // --px and --py run from -0.5 at the left and top edges of the window to 0.5 at the right and bottom.
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || scrollY > 1400) return
      scene.style.setProperty("--px", String(event.clientX / innerWidth - .5))
      scene.style.setProperty("--py", String(event.clientY / innerHeight - .5))
    }
    addEventListener("scroll", onScroll, { passive: true })
    addEventListener("pointermove", onPointer, { passive: true })
    return () => {
      seen.disconnect()
      removeEventListener("scroll", onScroll)
      removeEventListener("pointermove", onPointer)
    }
  }, [])
  return null
}

import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

// Layout, native dialogs and focus trapping are exercised in real Chromium by Playwright.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
}

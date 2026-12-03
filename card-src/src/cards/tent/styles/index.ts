// All tent-card styles in a fixed order (slider bubble first).
import { SLIDER_BUBBLE_CSS } from "../../../ui/slider";
import { CONFIRM_CSS } from "../../../ui/confirm";
import { baseStyles } from "./base";
import { tilesStyles } from "./tiles";
import { controlsStyles } from "./controls";
import { a11yStyles } from "./a11y";

export const tentStyles = [SLIDER_BUBBLE_CSS, baseStyles, tilesStyles, controlsStyles, CONFIRM_CSS, a11yStyles];

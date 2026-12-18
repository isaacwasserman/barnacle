import { createRoot } from "react-dom/client";
// The gallery is not exported, so the demo imports it from source.
import { HardwareGallery } from "../../../../packages/react/src/hardware/gallery";
import "./index.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<HardwareGallery />);

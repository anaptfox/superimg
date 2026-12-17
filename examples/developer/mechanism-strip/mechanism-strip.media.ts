import { image } from "@foxworth/superimg";
import { mechanismStrip } from "@foxworth/superimg/arrange";

export default image({
  size: { width: 1080, height: 1080 },
  render() {
    return mechanismStrip({
      question: "How does a media program become bytes?",
      workRemoved:
        "Opening five packages to learn which stage hands what to the next, and on what evidence",
      evidence: "derived",
      source: "Node runtime and encoder source",
      nodes: [
        { id: "types", label: "types", note: "media value" },
        { id: "core", label: "core", note: "Media IR" },
        { id: "resvg", label: "resvg", note: "rasterize" },
        { id: "node", label: "node", note: "encode" },
        { id: "cli", label: "cli", note: "export bundle" },
      ],
      edges: [
        { from: "types", to: "core", claim: "derived", label: "media value" },
        { from: "core", to: "resvg", claim: "derived", label: "laid-out tree" },
        { from: "resvg", to: "node", claim: "derived", label: "frame buffers" },
        { from: "node", to: "cli", claim: "derived", label: "file" },
      ],
      layout: {
        kind: "pipeline",
        order: ["types", "core", "resvg", "node", "cli"],
      },
    });
  },
});

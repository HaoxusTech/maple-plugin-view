import React from "react";
import { ReactFlow, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
export default function Flow({ p, edit, select }) {
  const flow = React.useRef(null);
  const nodes = p.items.map((i) => ({
    id: i.id,
    data: { label: i.label },
    draggable: i.editable && p.editable,
    position: { x: i.x * 10, y: i.y * 6 },
    style: {
      borderColor: i.color,
      background: i.color + "14",
      borderRadius: 12,
      fontWeight: 600,
    },
  }));
  const edges = p.links.map(([source, target], k) => ({
    id: "link" + k,
    source,
    target,
    markerEnd: { type: MarkerType.ArrowClosed },
    animated: true,
  }));
  return (
    <div className="plot">
      <ReactFlow
        key={JSON.stringify(p)}
        defaultNodes={nodes}
        onInit={(instance) => {
          flow.current = instance;
        }}
        defaultEdges={edges}
        fitView
        nodesConnectable={false}
        deleteKeyCode={null}
        onNodeClick={(_, n) => select(n.id)}
        onNodeDragStop={(_, n) => {
          // Restore the source while waiting for a committed position via SSE.
          flow.current?.setNodes(nodes);
          edit(n.id, {
            x: Math.max(0, Math.min(100, n.position.x / 10)),
            y: Math.max(0, Math.min(100, n.position.y / 6)),
          });
        }}
      />
    </div>
  );
}

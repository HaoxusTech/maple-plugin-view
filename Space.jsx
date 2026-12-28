import React, { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
export default function Space({ objects, edit, select, rev }) {
  const ref = useRef(),
    camera = useRef(),
    [failed, fail] = useState(false);
  useEffect(() => {
    const host = ref.current;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      fail(true);
      return;
    }
    const canvas = renderer.domElement;
    host.append(canvas);
    const scene = new T.Scene(),
      cam =
        camera.current ?? new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 5000);
    if (!camera.current) {
      cam.position.set(0, 0, 300);
      camera.current = cam;
    }
    const controls = new OrbitControls(cam, canvas);
    controls.enablePan = false;
    const draw = () => renderer.render(scene, cam);
    controls.addEventListener("change", draw);
    const light = new T.DirectionalLight(0xffffff, 3);
    light.position.set(-3, 6, 4);
    scene.add(light, new T.HemisphereLight(0xffffff, 0xafbde6, 1.8));
    const meshes = objects.map((i) => {
      let mesh;
      if (i.shape === "path") {
        const geo = new T.BufferGeometry().setFromPoints(
          i.points.map((p) => new T.Vector3(...p)),
        );
        mesh = new T.Line(geo, new T.LineBasicMaterial({ color: i.color }));
      } else {
        const geo = {
          box: () => new T.BoxGeometry(),
          sphere: () => new T.SphereGeometry(0.5, 48, 32),
          torus: () => new T.TorusGeometry(0.4, 0.1, 24, 80),
          cylinder: () => new T.CylinderGeometry(0.5, 0.5, 1, 48),
          cone: () => new T.ConeGeometry(0.5, 1, 48),
        }[i.shape]();
        mesh = new T.Mesh(
          geo,
          new T.MeshStandardMaterial({ color: i.color, roughness: 0.42 }),
        );
        mesh.scale.set(...i.size);
      }
      mesh.position.set(i.x - 50, 50 - i.y, i.z);
      mesh.userData = i;
      scene.add(mesh);
      return mesh;
    });
    const resize = new ResizeObserver(() => {
      const w = host.clientWidth,
        h = host.clientHeight,
        k = 56 / Math.min(w, h);
      cam.left = -w * k;
      cam.right = w * k;
      cam.top = h * k;
      cam.bottom = -h * k;
      cam.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h);
      draw();
    });
    resize.observe(host);
    const ray = new T.Raycaster();
    let target, origin, start;
    function cast(e) {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - b.left)) / b.width - 1,
          1 - (2 * (e.clientY - b.top)) / b.height,
        ),
        cam,
      );
    }
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        cast(e);
        target = ray.intersectObjects(meshes)[0]?.object;
        if (!target) return;
        controls.enabled = false;
        canvas.setPointerCapture(e.pointerId);
        origin = target.position.clone();
        start = ray.ray.origin.clone();
      },
      true,
    );
    canvas.onpointermove = (e) => {
      if (!target?.userData.editable) return;
      cast(e);
      target.position.copy(ray.ray.origin).sub(start).add(origin);
      target.position.x = T.MathUtils.clamp(target.position.x, -50, 50);
      target.position.y = T.MathUtils.clamp(target.position.y, -50, 50);
      draw();
    };
    canvas.onlostpointercapture = () => {
      controls.enabled = true;
      if (!target) return;
      const { id } = target.userData,
        { x, y, z } = target.position;
      const moved = target.position.distanceTo(origin) > 0.01;
      // Show only committed positions once the preview ends.
      target.position.copy(origin);
      draw();
      if (moved) edit(id, { x: x + 50, y: 50 - y, z });
      else select(id);
      target = null;
    };
    return () => {
      resize.disconnect();
      controls.dispose();
      meshes.forEach((m) => {
        m.geometry.dispose();
        m.material.dispose();
      });
      renderer.dispose();
      canvas.remove();
    };
  }, [rev, JSON.stringify(objects)]);
  return (
    <div className="space" ref={ref}>
      {failed && (
        <p>WebGL unavailable. Open in a WebGL browser or ask for a chart.</p>
      )}
    </div>
  );
}

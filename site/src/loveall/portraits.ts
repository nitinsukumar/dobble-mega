import { DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, SRGBColorSpace, Scene, WebGLRenderer } from 'three';
import type { Character } from '../../../shared/loveall/people.ts';
import { loadModel } from './models.ts';
import { makeCharacter } from './toon.ts';

const SIZE = 320;

/** Photographs each character once, from the same models that play. */
export async function takePortraits(cast: readonly Character[], got: (name: string, url: string) => void) {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  try {
    renderer.setSize(SIZE, SIZE, false);
    renderer.outputColorSpace = SRGBColorSpace;
    for (const c of cast) {
      const scene = new Scene();
      scene.add(new HemisphereLight('#ffffff', '#b9a9d0', 1.7));
      const sun = new DirectionalLight('#fff4dc', 2.6);
      sun.position.set(2, 3, 4);
      scene.add(sun);
      const body = makeCharacter(await loadModel(c.build), c);
      body.mesh.rotation.y = -0.3;
      scene.add(body.mesh);
      const y = body.rest.head.y + 0.14;
      const camera = new PerspectiveCamera(24, 1, 0.1, 20);
      camera.position.set(0, y + 0.06, 2.15);
      camera.lookAt(0, y - 0.02, 0);
      renderer.render(scene, camera);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
      if (blob) got(c.name, URL.createObjectURL(blob));
      body.mesh.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

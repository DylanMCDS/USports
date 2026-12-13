/**
 * Los avatares del espejo en la escena de three: uno por persona con AvatarSpec listo, que aparece y desaparece
 * escalando, sigue su lugar en la cancha y copia su pose en espejo. Libera todo al irse cada persona.
 */
import * as THREE from "three";
import type { AvatarSpec } from "@/lib/contracts";
import { buildCharacter, type Character } from "@/components/avatar/buildCharacter";
import type { MirrorEngine } from "./engine";
import { mirrorPose, STAGE, toJoints } from "./mirror";

interface Slot {
  group: THREE.Group;
  char: Character;
  /** 0..1 */
  fade: number;
}

export class Cast {
  private slots = new Map<number, Slot>();
  private disc = new THREE.CircleGeometry(0.5, 40).rotateX(-Math.PI / 2);
  private shadow = new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.38, depthWrite: false }); // design-lint: ok · sombra
  private spot: THREE.MeshBasicMaterial;

  constructor(glow: string) {
    this.spot = new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.12, depthWrite: false });
  }

  get size() {
    return this.slots.size;
  }

  sync(engine: MirrorEngine, scene: THREE.Object3D, dt: number) {
    for (const p of engine.people.values()) {
      if (!p.spec) continue;
      let slot = this.slots.get(p.id);
      if (!slot) {
        slot = this.add(p.spec, scene);
        slot.group.position.set(p.target.x, 0, p.target.z);
        this.slots.set(p.id, slot);
      }
      const k = 1 - Math.exp(-dt * 4); // se desliza a su lugar, sin tirones
      slot.group.position.x += (p.target.x - slot.group.position.x) * k;
      slot.group.position.z += (p.target.z - slot.group.position.z) * k;
      slot.char.setJoints(toJoints(mirrorPose(p.pose)), null);
      slot.char.update(dt);
      slot.fade = Math.min(1, slot.fade + dt * 4);
      slot.group.scale.setScalar(Math.max(0.001, 1 - (1 - slot.fade) ** 3));
    }
    for (const [id, slot] of this.slots) {
      if (engine.people.get(id)?.spec) continue;
      slot.fade -= dt * 3;
      if (slot.fade <= 0) this.remove(id, slot, scene);
      else slot.group.scale.setScalar(Math.max(0.001, slot.fade));
    }
  }

  dispose(scene: THREE.Object3D) {
    for (const [id, slot] of this.slots) this.remove(id, slot, scene);
    this.disc.dispose();
    this.shadow.dispose();
    this.spot.dispose();
  }

  private add(spec: AvatarSpec, scene: THREE.Object3D): Slot {
    const group = new THREE.Group();
    const spot = new THREE.Mesh(this.disc, this.spot);
    spot.scale.setScalar(2.6);
    spot.position.y = 0.008;
    const shadow = new THREE.Mesh(this.disc, this.shadow);
    shadow.scale.setScalar(1.1);
    shadow.position.y = 0.009;
    const char = buildCharacter(spec, { shared: true });
    char.root.rotation.y = STAGE.facing;
    char.snap("idle", 0.3);
    group.add(spot, shadow, char.root);
    group.scale.setScalar(0.001);
    scene.add(group);
    return { group, char, fade: 0 };
  }

  private remove(id: number, slot: Slot, scene: THREE.Object3D) {
    scene.remove(slot.group);
    slot.char.dispose();
    this.slots.delete(id);
  }
}

import * as T from 'three';

// Original geometry for source-only checkouts; physics still uses the Octane hitbox.
export function makePracticeCar() {
  const car = new T.Group();
  car.name = 'PracticeCar';
  const paint = new T.MeshStandardMaterial({ name: 'Octane_Body', color: 0x2868ed, metalness: .3, roughness: .4 });
  const trim = new T.MeshStandardMaterial({ color: 0x18212b, roughness: .65 });
  const glass = new T.MeshStandardMaterial({ color: 0x182d42, metalness: .55, roughness: .2 });
  const rim = new T.MeshStandardMaterial({ color: 0x7a92a5, metalness: .7, roughness: .3 });
  const box = (size, position, material) => {
    const mesh = new T.Mesh(new T.BoxGeometry(...size), material);
    mesh.position.set(...position);
    car.add(mesh);
    return mesh;
  };
  box([112, 60, 22], [0, 0, 10], paint);
  box([44, 49, 18], [-5, 0, 28], glass);
  box([48, 52, 3], [-5, 0, 39], paint);
  box([7, 62, 8], [57, 0, 4], trim);
  box([7, 62, 8], [-57, 0, 4], trim);
  box([14, 70, 4], [-47, 0, 38], paint);
  for (const y of [-20, 20]) box([4, 4, 14], [-47, y, 29], trim);
  for (const [x, end] of [[42, 'F'], [-36, 'B']]) {
    for (const [y, side] of [[-34, 'R'], [34, 'L']]) {
      const wheel = new T.Group();
      wheel.name = `Dieci ${end}${side}`;
      wheel.position.set(x, y, -3);
      if (side === 'L') wheel.rotation.z = Math.PI;
      const tire = new T.Mesh(new T.CylinderGeometry(13, 13, 11, 16), trim);
      tire.name = 'PracticeTread';
      const hub = new T.Mesh(new T.CylinderGeometry(7, 7, 11.4, 10), rim);
      wheel.add(tire, hub);
      car.add(wheel);
    }
  }
  for (const y of [-9, 9]) {
    for (const z of [4, 10, 16]) {
      const nozzle = new T.Mesh(new T.CylinderGeometry(2.8, 3.5, 7, 10), trim);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(-59, y, z);
      car.add(nozzle);
    }
  }
  return car;
}

// @ts-nocheck
import * as T from 'three';

// Trim the line of sight to a selected subject without removing the forest.
// Keep one original transform per tree. Updating a handful of instance slots
// leaves the normal batches, geometry and picking ids intact.
export function canopySight(land) {
  const trees=[], transform=new T.Matrix4(), position=new T.Vector3(), world=new T.Vector3();
  const size=new T.Vector3(), center=new T.Vector3(), column=new T.Vector3(), tiny=new T.Vector3().setScalar(.00001);
  for (const set of land.group.children) {
    if (!set.isInstancedMesh) continue;
    const geo=set.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    geo.boundingBox.getSize(size);
    if (size.y<.64) continue; // grass, rock chips, mushrooms
    geo.boundingBox.getCenter(center);
    for (let i=0;i<set.count;i++) {
      const matrix=new T.Matrix4();
      set.getMatrixAt(i,matrix);
      const scale=matrix.getMaxScaleOnAxis();
      trees.push({set,i,matrix,center:center.clone().applyMatrix4(matrix),
        width:scale*Math.max(size.x,size.z)*.48,height:scale*size.y*.47,hidden:false});
    }
  }
  for (const house of land.cottages || []) trees.push(house,house.smoke);
  // A portrait needs a single ray. A filtered view can also pass the
  // centres and radii of the few clearings in that realm.
  const rays=[];
  let count=0;
  function aim(eye,target,radius) {
    const line=rays[count] ||= {ray:new T.Vector3()};
    count++;
    line.radius=radius;
    line.target=target;
    line.distance=Math.max(.0001,line.ray.copy(eye).sub(target).length());
    line.ray.normalize();
  }
  return function clearView(eye, target, radius, clearings) {
    if (!count && !target && !clearings?.length) return;
    count=0;
    if (target) aim(eye,target,radius);
    if (clearings) for (const sample of clearings) aim(eye,sample.center,sample.radius);
    const group=land.group;
    if (count) group.updateWorldMatrix(true,false);
    const k=group.matrixWorld.getMaxScaleOnAxis();
    let buildingsChanged=false;
    for (const tree of trees) {
      let hidden=false;
      if (count) world.copy(tree.center).applyMatrix4(group.matrixWorld);
      for (let i=0;i<count;i++) {
        const {ray,target,radius,distance}=rays[i];
        position.copy(world).sub(target);
        const depth=ray.dot(position);
        if (depth>0 && depth<distance+tree.width*k) {
          // Closest sample on the trunk and crown, in world units.
          column.copy(position).addScaledVector(ray,-depth);
          column.y=Math.sign(column.y)*Math.max(0,Math.abs(column.y)-tree.height*k);
          const margin=tree.width*k+radius*Math.max(.16,1-depth/distance);
          hidden=column.length()<margin*(tree.hidden?1.12:1);
          if (hidden) break;
        }
      }
      if (hidden===tree.hidden) continue;
      tree.hidden=hidden;
      if (!tree.set) { buildingsChanged=true; continue; }
      transform.copy(tree.matrix);
      if (hidden) transform.scale(tiny);
      tree.set.setMatrixAt(tree.i,transform);
      tree.set.instanceMatrix.needsUpdate=true;
    }
    if (buildingsChanged) land.showCottages();
  };
}

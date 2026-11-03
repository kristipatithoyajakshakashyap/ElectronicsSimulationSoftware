// ROS 2 interface definitions (messages, services, actions) with the real package / field names and defaults.
// Field types: bool, byte, char, int8…int64, uint8…uint64, float32, float64, string, a message 'pkg/Type', and
// arrays 'T[]' / 'T[N]'. Used to create messages (rclpy msg classes, built-in nodes) and by `ros2 interface show`.

type Fields = [string, string, unknown?][];   // [name, type, default]
export interface MsgDef { fields: Fields; consts?: Record<string, number | string> }
export interface SrvDef { req: Fields; res: Fields; consts?: Record<string, number> }
export interface ActionDef { goal: Fields; result: Fields; feedback: Fields }

const F64 = 'float64', F32 = 'float32';
const xyz: Fields = [['x', F64], ['y', F64], ['z', F64]];
export const MSGS: Record<string, MsgDef> = {
  'builtin_interfaces/msg/Time': { fields: [['sec', 'int32'], ['nanosec', 'uint32']] },
  'builtin_interfaces/msg/Duration': { fields: [['sec', 'int32'], ['nanosec', 'uint32']] },
  'std_msgs/msg/Header': { fields: [['stamp', 'builtin_interfaces/msg/Time'], ['frame_id', 'string']] },
  'std_msgs/msg/String': { fields: [['data', 'string']] },
  'std_msgs/msg/Bool': { fields: [['data', 'bool']] },
  'std_msgs/msg/Empty': { fields: [] },
  'std_msgs/msg/Int8': { fields: [['data', 'int8']] },
  'std_msgs/msg/Int16': { fields: [['data', 'int16']] },
  'std_msgs/msg/Int32': { fields: [['data', 'int32']] },
  'std_msgs/msg/Int64': { fields: [['data', 'int64']] },
  'std_msgs/msg/UInt8': { fields: [['data', 'uint8']] },
  'std_msgs/msg/UInt16': { fields: [['data', 'uint16']] },
  'std_msgs/msg/UInt32': { fields: [['data', 'uint32']] },
  'std_msgs/msg/Float32': { fields: [['data', F32]] },
  'std_msgs/msg/Float64': { fields: [['data', F64]] },
  'std_msgs/msg/ColorRGBA': { fields: [['r', F32], ['g', F32], ['b', F32], ['a', F32]] },
  'std_msgs/msg/Float32MultiArray': { fields: [['data', `${F32}[]`]] },
  'std_msgs/msg/Int32MultiArray': { fields: [['data', 'int32[]']] },
  'geometry_msgs/msg/Vector3': { fields: xyz },
  'geometry_msgs/msg/Point': { fields: xyz },
  'geometry_msgs/msg/Point32': { fields: [['x', F32], ['y', F32], ['z', F32]] },
  'geometry_msgs/msg/Quaternion': { fields: [['x', F64], ['y', F64], ['z', F64], ['w', F64, 1]] },
  'geometry_msgs/msg/Pose': { fields: [['position', 'geometry_msgs/msg/Point'], ['orientation', 'geometry_msgs/msg/Quaternion']] },
  'geometry_msgs/msg/Pose2D': { fields: [['x', F64], ['y', F64], ['theta', F64]] },
  'geometry_msgs/msg/PoseStamped': { fields: [['header', 'std_msgs/msg/Header'], ['pose', 'geometry_msgs/msg/Pose']] },
  'geometry_msgs/msg/PoseWithCovariance': { fields: [['pose', 'geometry_msgs/msg/Pose'], ['covariance', `${F64}[36]`]] },
  'geometry_msgs/msg/PoseWithCovarianceStamped': { fields: [['header', 'std_msgs/msg/Header'], ['pose', 'geometry_msgs/msg/PoseWithCovariance']] },
  'geometry_msgs/msg/Twist': { fields: [['linear', 'geometry_msgs/msg/Vector3'], ['angular', 'geometry_msgs/msg/Vector3']] },
  'geometry_msgs/msg/TwistStamped': { fields: [['header', 'std_msgs/msg/Header'], ['twist', 'geometry_msgs/msg/Twist']] },
  'geometry_msgs/msg/TwistWithCovariance': { fields: [['twist', 'geometry_msgs/msg/Twist'], ['covariance', `${F64}[36]`]] },
  'geometry_msgs/msg/Transform': { fields: [['translation', 'geometry_msgs/msg/Vector3'], ['rotation', 'geometry_msgs/msg/Quaternion']] },
  'geometry_msgs/msg/TransformStamped': { fields: [['header', 'std_msgs/msg/Header'], ['child_frame_id', 'string'], ['transform', 'geometry_msgs/msg/Transform']] },
  'geometry_msgs/msg/PointStamped': { fields: [['header', 'std_msgs/msg/Header'], ['point', 'geometry_msgs/msg/Point']] },
  'geometry_msgs/msg/Polygon': { fields: [['points', 'geometry_msgs/msg/Point32[]']] },
  'sensor_msgs/msg/LaserScan': { fields: [['header', 'std_msgs/msg/Header'], ['angle_min', F32], ['angle_max', F32], ['angle_increment', F32], ['time_increment', F32], ['scan_time', F32], ['range_min', F32], ['range_max', F32], ['ranges', `${F32}[]`], ['intensities', `${F32}[]`]] },
  'sensor_msgs/msg/Imu': { fields: [['header', 'std_msgs/msg/Header'], ['orientation', 'geometry_msgs/msg/Quaternion'], ['orientation_covariance', `${F64}[9]`], ['angular_velocity', 'geometry_msgs/msg/Vector3'], ['angular_velocity_covariance', `${F64}[9]`], ['linear_acceleration', 'geometry_msgs/msg/Vector3'], ['linear_acceleration_covariance', `${F64}[9]`]] },
  'sensor_msgs/msg/Range': { fields: [['header', 'std_msgs/msg/Header'], ['radiation_type', 'uint8'], ['field_of_view', F32], ['min_range', F32], ['max_range', F32], ['range', F32]], consts: { ULTRASOUND: 0, INFRARED: 1 } },
  'sensor_msgs/msg/JointState': { fields: [['header', 'std_msgs/msg/Header'], ['name', 'string[]'], ['position', `${F64}[]`], ['velocity', `${F64}[]`], ['effort', `${F64}[]`]] },
  'sensor_msgs/msg/BatteryState': { fields: [['header', 'std_msgs/msg/Header'], ['voltage', F32], ['temperature', F32], ['current', F32], ['charge', F32], ['capacity', F32], ['design_capacity', F32], ['percentage', F32], ['power_supply_status', 'uint8'], ['present', 'bool']] },
  'sensor_msgs/msg/NavSatFix': { fields: [['header', 'std_msgs/msg/Header'], ['latitude', F64], ['longitude', F64], ['altitude', F64]] },
  'sensor_msgs/msg/Image': { fields: [['header', 'std_msgs/msg/Header'], ['height', 'uint32'], ['width', 'uint32'], ['encoding', 'string'], ['is_bigendian', 'uint8'], ['step', 'uint32'], ['data', 'uint8[]']] },
  'sensor_msgs/msg/CameraInfo': { fields: [['header', 'std_msgs/msg/Header'], ['height', 'uint32'], ['width', 'uint32'], ['distortion_model', 'string'], ['d', `${F64}[]`], ['k', `${F64}[9]`]] },
  'nav_msgs/msg/MapMetaData': { fields: [['map_load_time', 'builtin_interfaces/msg/Time'], ['resolution', F32], ['width', 'uint32'], ['height', 'uint32'], ['origin', 'geometry_msgs/msg/Pose']] },
  'nav_msgs/msg/OccupancyGrid': { fields: [['header', 'std_msgs/msg/Header'], ['info', 'nav_msgs/msg/MapMetaData'], ['data', 'int8[]']] },
  'nav_msgs/msg/Odometry': { fields: [['header', 'std_msgs/msg/Header'], ['child_frame_id', 'string'], ['pose', 'geometry_msgs/msg/PoseWithCovariance'], ['twist', 'geometry_msgs/msg/TwistWithCovariance']] },
  'nav_msgs/msg/Path': { fields: [['header', 'std_msgs/msg/Header'], ['poses', 'geometry_msgs/msg/PoseStamped[]']] },
  'tf2_msgs/msg/TFMessage': { fields: [['transforms', 'geometry_msgs/msg/TransformStamped[]']] },
  'visualization_msgs/msg/Marker': { fields: [['header', 'std_msgs/msg/Header'], ['ns', 'string'], ['id', 'int32'], ['type', 'int32'], ['action', 'int32'], ['pose', 'geometry_msgs/msg/Pose'], ['scale', 'geometry_msgs/msg/Vector3'], ['color', 'std_msgs/msg/ColorRGBA'], ['points', 'geometry_msgs/msg/Point[]'], ['text', 'string']], consts: { ARROW: 0, CUBE: 1, SPHERE: 2, CYLINDER: 3, LINE_STRIP: 4, LINE_LIST: 5, POINTS: 8, TEXT_VIEW_FACING: 9, ADD: 0, MODIFY: 0, DELETE: 2, DELETEALL: 3 } },
  'visualization_msgs/msg/MarkerArray': { fields: [['markers', 'visualization_msgs/msg/Marker[]']] },
  'trajectory_msgs/msg/JointTrajectoryPoint': { fields: [['positions', `${F64}[]`], ['velocities', `${F64}[]`], ['accelerations', `${F64}[]`], ['effort', `${F64}[]`], ['time_from_start', 'builtin_interfaces/msg/Duration']] },
  'trajectory_msgs/msg/JointTrajectory': { fields: [['header', 'std_msgs/msg/Header'], ['joint_names', 'string[]'], ['points', 'trajectory_msgs/msg/JointTrajectoryPoint[]']] },
  'action_msgs/msg/GoalStatus': { fields: [['status', 'int8']], consts: { STATUS_UNKNOWN: 0, STATUS_ACCEPTED: 1, STATUS_EXECUTING: 2, STATUS_CANCELING: 3, STATUS_SUCCEEDED: 4, STATUS_CANCELED: 5, STATUS_ABORTED: 6 } },
  'rcl_interfaces/msg/Log': { fields: [['stamp', 'builtin_interfaces/msg/Time'], ['level', 'uint8'], ['name', 'string'], ['msg', 'string'], ['file', 'string'], ['function', 'string'], ['line', 'uint32']], consts: { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40, FATAL: 50 } },
};
export const SRVS: Record<string, SrvDef> = {
  'std_srvs/srv/Empty': { req: [], res: [] },
  'std_srvs/srv/Trigger': { req: [], res: [['success', 'bool'], ['message', 'string']] },
  'std_srvs/srv/SetBool': { req: [['data', 'bool']], res: [['success', 'bool'], ['message', 'string']] },
  'example_interfaces/srv/AddTwoInts': { req: [['a', 'int64'], ['b', 'int64']], res: [['sum', 'int64']] },
  'example_interfaces/srv/SetBool': { req: [['data', 'bool']], res: [['success', 'bool'], ['message', 'string']] },
  'nav_msgs/srv/GetMap': { req: [], res: [['map', 'nav_msgs/msg/OccupancyGrid']] },
};
export const ACTIONS: Record<string, ActionDef> = {
  'nav2_msgs/action/NavigateToPose': { goal: [['pose', 'geometry_msgs/msg/PoseStamped'], ['behavior_tree', 'string']], result: [['error_code', 'uint16']], feedback: [['current_pose', 'geometry_msgs/msg/PoseStamped'], ['navigation_time', 'builtin_interfaces/msg/Duration'], ['estimated_time_remaining', 'builtin_interfaces/msg/Duration'], ['number_of_recoveries', 'int16'], ['distance_remaining', F32]] },
  'nav2_msgs/action/FollowWaypoints': { goal: [['poses', 'geometry_msgs/msg/PoseStamped[]']], result: [['missed_waypoints', 'int32[]']], feedback: [['current_waypoint', 'uint32']] },
  'control_msgs/action/FollowJointTrajectory': { goal: [['trajectory', 'trajectory_msgs/msg/JointTrajectory']], result: [['error_code', 'int32'], ['error_string', 'string']], feedback: [['joint_names', 'string[]'], ['actual', 'trajectory_msgs/msg/JointTrajectoryPoint'], ['desired', 'trajectory_msgs/msg/JointTrajectoryPoint']] },
  'example_interfaces/action/Fibonacci': { goal: [['order', 'int32']], result: [['sequence', 'int32[]']], feedback: [['sequence', 'int32[]']] },
};

/** "geometry_msgs/Twist", "geometry_msgs/msg/Twist" -> full name. */
export function fullType(t: string): string {
  if (MSGS[t] || SRVS[t] || ACTIONS[t]) return t;
  const [pkg, name] = t.split('/').filter((x, i, a) => !(a.length === 3 && i === 1));
  for (const kind of ['msg', 'srv', 'action']) { const n = `${pkg}/${kind}/${name}`; if (MSGS[n] || SRVS[n] || ACTIONS[n]) return n; }
  return t;
}
const INT = /^u?int(8|16|32|64)$|^byte$|^char$/;
/** Default value of a field type; `mk` builds nested messages (lets the caller choose JS or Python values). */
export function defaultOf(type: string, mk: (t: string) => any, float: (v: number) => any, dflt?: unknown): any {
  const arr = /^(.*)\[(\d*)\]$/.exec(type);
  if (arr) { const n = arr[2] ? +arr[2] : 0; return Array.from({ length: n }, () => defaultOf(arr[1], mk, float)); }
  if (type === 'float32' || type === 'float64') return float(typeof dflt === 'number' ? dflt : 0);
  if (INT.test(type)) return typeof dflt === 'number' ? dflt : 0;
  if (type === 'bool') return !!dflt;
  if (type === 'string') return typeof dflt === 'string' ? dflt : '';
  return mk(fullType(type));
}
/** A new message as a plain JS object (numbers as JS numbers): built-in nodes use this. */
export function makeMsg(type: string, init: Record<string, any> = {}): any {
  const def = MSGS[fullType(type)];
  if (!def) throw new Error(`unknown message type ${type}`);
  const o: any = { __type: fullType(type) };
  for (const [n, t, d] of def.fields) o[n] = defaultOf(t, (x) => makeMsg(x), (v) => v, d);
  return Object.assign(o, init);
}
/** `ros2 interface show` text. */
export function interfaceText(type: string): string {
  const t = fullType(type);
  const f = (fs: Fields) => fs.map(([n, ty, d]) => `${ty.replace(/^(\w+)\/msg\//, '$1/')} ${n}${d !== undefined ? ` ${d}` : ''}`).join('\n');
  if (MSGS[t]) return [...Object.entries(MSGS[t].consts || {}).map(([k, v]) => `${typeof v === 'number' ? 'int32' : 'string'} ${k}=${v}`), f(MSGS[t].fields)].filter(Boolean).join('\n');
  if (SRVS[t]) return `${f(SRVS[t].req)}\n---\n${f(SRVS[t].res)}`;
  if (ACTIONS[t]) return `# goal\n${f(ACTIONS[t].goal)}\n---\n# result\n${f(ACTIONS[t].result)}\n---\n# feedback\n${f(ACTIONS[t].feedback)}`;
  return `Unknown interface: ${type}`;
}
export const ALL_INTERFACES = () => [...Object.keys(MSGS), ...Object.keys(SRVS), ...Object.keys(ACTIONS)];

// ROS 2 examples: a Raspberry Pi runs rclpy nodes; the robots in the Play area speak ROS 2 (cmd_vel, odom, scan,
// TF, joint states) and the built-in Nav2-lite navigates. Same code shape as on a real ROS 2 Humble robot.
import { Build } from './build.ts';
import type { Example } from './list.ts';

const DRIVE_SQUARE = `# rclpy: drive a 0.6 m square with /cmd_vel, using /odom to measure distance and turn angle.
import math
import rclpy
from rclpy.node import Node
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry


def yaw_of(q):
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class SquareDriver(Node):
    def __init__(self):
        super().__init__('square_driver')
        self.declare_parameter('side', 0.6)
        self.side = self.get_parameter('side').value
        self.pub = self.create_publisher(Twist, '/cmd_vel', 10)
        self.create_subscription(Odometry, '/odom', self.on_odom, 10)
        self.pose = None
        self.state = 'forward'
        self.start = None
        self.sides = 0
        self.create_timer(0.05, self.control)

    def on_odom(self, msg):
        p = msg.pose.pose
        self.pose = (p.position.x, p.position.y, yaw_of(p.orientation))

    def control(self):
        if self.pose is None:
            return
        x, y, yaw = self.pose
        if self.start is None:
            self.start = self.pose
        cmd = Twist()
        if self.state == 'forward':
            if math.hypot(x - self.start[0], y - self.start[1]) < self.side:
                cmd.linear.x = 0.2
            else:
                self.state, self.start = 'turn', self.pose
        elif self.state == 'turn':
            turned = abs(math.atan2(math.sin(yaw - self.start[2]), math.cos(yaw - self.start[2])))
            if turned < math.pi / 2 - 0.05:
                cmd.angular.z = 0.8
            else:
                self.sides += 1
                self.get_logger().info('side %d done at (%.2f, %.2f)' % (self.sides, x, y))
                self.state, self.start = ('forward', self.pose) if self.sides < 4 else ('done', None)
        self.pub.publish(cmd)


def main():
    rclpy.init()
    node = SquareDriver()
    rclpy.spin(node)


main()
`;

const AVOID = `# rclpy: wander the maze with the LiDAR (/scan): drive on, turn away from the nearest obstacle in front.
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from geometry_msgs.msg import Twist
from sensor_msgs.msg import LaserScan


class Avoider(Node):
    def __init__(self):
        super().__init__('lidar_avoider')
        self.pub = self.create_publisher(Twist, '/cmd_vel', 10)
        self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)

    def sector(self, scan, deg_from, deg_to):
        # Index 180 is straight ahead (angle 0); angles grow counter-clockwise (to the left).
        vals = [r for r in scan.ranges[180 + deg_from:180 + deg_to] if r > scan.range_min]
        return min(vals) if vals else scan.range_max

    def on_scan(self, scan):
        front = self.sector(scan, -20, 21)
        left = self.sector(scan, 30, 90)
        right = self.sector(scan, -90, -30)
        cmd = Twist()
        if front < 0.35:
            cmd.angular.z = 1.2 if left > right else -1.2
        else:
            cmd.linear.x = 0.18
            cmd.angular.z = 0.6 * (left - right)
        self.pub.publish(cmd)
        self.get_logger().info('front %.2f m' % front, throttle_duration_sec=1.0)


rclpy.init()
rclpy.spin(Avoider())
`;

const NAV2 = `# rclpy: Nav2's navigate_to_pose action, through a list of waypoints (the BasicNavigator idea, step by step).
import math
import rclpy
from rclpy.node import Node
from rclpy.action import ActionClient
from nav2_msgs.action import NavigateToPose

# Map frame: x to the right, y away from the camera; the robot starts at (-1.6, -1.6), bottom left.
WAYPOINTS = [(0.3, -1.3), (0.0, 0.0), (1.5, -1.3), (-1.3, 1.3)]


class Patrol(Node):
    def __init__(self):
        super().__init__('patrol')
        self.client = ActionClient(self, NavigateToPose, 'navigate_to_pose')

    def go(self, x, y):
        goal = NavigateToPose.Goal()
        goal.pose.header.frame_id = 'map'
        goal.pose.pose.position.x = x
        goal.pose.pose.position.y = y
        goal.pose.pose.orientation.w = 1.0
        self.get_logger().info('going to (%.1f, %.1f)' % (x, y))
        sent = self.client.send_goal_async(goal, feedback_callback=self.feedback)
        rclpy.spin_until_future_complete(self, sent)
        handle = sent.result()
        if not handle.accepted:
            self.get_logger().error('goal rejected')
            return False
        result = handle.get_result_async()
        rclpy.spin_until_future_complete(self, result)
        ok = result.result().status == 4   # GoalStatus.STATUS_SUCCEEDED
        self.get_logger().info('reached' if ok else 'failed (status %d)' % result.result().status)
        return ok

    def feedback(self, msg):
        self.get_logger().info('%.2f m to go' % msg.feedback.distance_remaining, throttle_duration_sec=2.0)


rclpy.init()
node = Patrol()
node.client.wait_for_server()
for x, y in WAYPOINTS:
    node.go(x, y)
node.get_logger().info('patrol finished')
`;

const SLAM = `# rclpy: map an unknown room with SLAM while driving to a goal: the /map grows from the LiDAR as the robot moves.
import rclpy
from rclpy.node import Node
from rclpy.action import ActionClient
from nav2_msgs.action import NavigateToPose
from nav_msgs.msg import OccupancyGrid
from rclpy.qos import QoSProfile, DurabilityPolicy


class Explorer(Node):
    def __init__(self):
        super().__init__('explorer')
        self.client = ActionClient(self, NavigateToPose, 'navigate_to_pose')
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(OccupancyGrid, '/map', self.on_map, latched)
        self.known = 0

    def on_map(self, m):
        known = sum(1 for v in m.data if v >= 0)
        if known - self.known > 200:
            self.known = known
            self.get_logger().info('map: %d of %d cells known' % (known, len(m.data)))


rclpy.init()
node = Explorer()
node.client.wait_for_server()
goal = NavigateToPose.Goal()
goal.pose.header.frame_id = 'map'
goal.pose.pose.position.x = -1.3
goal.pose.pose.position.y = 1.3
goal.pose.pose.orientation.w = 1.0
f = node.client.send_goal_async(goal)
rclpy.spin_until_future_complete(node, f)
r = f.result().get_result_async()
rclpy.spin_until_future_complete(node, r)
node.get_logger().info('arrived, map has %d known cells' % node.known)
rclpy.spin(node)
`;

const ARM = `# rclpy: move the arm with trajectory_msgs/JointTrajectory (what MoveIt sends to the controller).
import rclpy
from rclpy.node import Node
from trajectory_msgs.msg import JointTrajectory, JointTrajectoryPoint
from sensor_msgs.msg import JointState

JOINTS = ['base_joint', 'shoulder_joint', 'elbow_joint', 'gripper_joint']
POSES = [[0.0, 0.0, 0.0, 0.0], [0.8, 0.4, -0.6, 0.5], [-0.8, 0.4, -0.6, -0.3], [0.0, -0.3, 0.5, 0.0]]


class Waver(Node):
    def __init__(self):
        super().__init__('arm_waver')
        self.pub = self.create_publisher(JointTrajectory, '/joint_trajectory', 10)
        self.create_subscription(JointState, '/joint_states', self.on_state, 10)
        self.step = 0
        self.create_timer(2.0, self.send)

    def on_state(self, msg):
        self.base = msg.position[0]

    def send(self):
        traj = JointTrajectory()
        traj.joint_names = JOINTS
        point = JointTrajectoryPoint()
        point.positions = POSES[self.step % len(POSES)]
        point.time_from_start.sec = 1
        traj.points = [point]
        self.pub.publish(traj)
        self.get_logger().info('pose %d' % (self.step % len(POSES)))
        self.step += 1


rclpy.init()
rclpy.spin(Waver())
`;

/** A Raspberry Pi running the ROS 2 node, and the robot with its ROS 2 interface on. */
function rosBench(name: string, robot: string, props: Record<string, unknown>, code: string) {
  const b = new Build(name);
  b.step('Robot', 'The robot with "ROS 2 interface" on (Properties): it publishes /odom, /tf, /imu (and /scan with the LiDAR) and follows /cmd_vel.');
  b.part(robot, 0, 0, { ros: true, ...props }, 0, 'Robot');
  b.step('Raspberry Pi', 'A Raspberry Pi 4 runs the ROS 2 node (rclpy). On a real robot it would sit on the chassis, connected over WiFi / DDS.');
  const pi = b.part('rpi4', 220, 0, {}, 0, 'Raspberry Pi (ROS 2)');
  b.p.activeBoard = pi;
  return b.code(code, 'python');
}

export const ROS_EXAMPLES: Example[] = [
  {
    id: 'ros-square', title: 'ROS 2: drive a square (cmd_vel + odom)', category: 'ROS 2', level: 'Intermediate', board: 'Raspberry Pi 4 + robot car', lang: 'Python', arena: 'sandbox',
    summary: 'An rclpy node publishes geometry_msgs/Twist on /cmd_vel and reads nav_msgs/Odometry on /odom to drive a 0.6 m square. Open the ROS 2 tab to see the graph and topics.',
    tryIt: 'Press Run and open the Play area. In the ROS 2 tab, try: ros2 topic echo /odom --once, ros2 node info /square_driver.',
    make: () => rosBench('ROS 2: drive a square', 'robot-car', { style: 'edu2wd', drive: '2wd', line: 0, sonar: false, lidar: true }, DRIVE_SQUARE),
  },
  {
    id: 'ros-avoid', title: 'ROS 2: LiDAR obstacle avoidance', category: 'ROS 2', level: 'Intermediate', board: 'Raspberry Pi 4 + robot car', lang: 'Python', arena: 'maze',
    summary: 'The 360° LiDAR publishes sensor_msgs/LaserScan on /scan (best-effort QoS). The node looks at the front, left and right sectors and steers away from walls.',
    tryIt: 'Press Run and open the Play area (Obstacle maze): the red dots are the LiDAR points (RViz-lite). Teleop in the ROS 2 tab overrides it while you hold a key.',
    make: () => rosBench('ROS 2: LiDAR obstacle avoidance', 'robot-car', { style: 'smart4wd', drive: '2wd', line: 0, sonar: false, lidar: true }, AVOID),
  },
  {
    id: 'ros-nav2', title: 'ROS 2: Nav2 waypoint patrol', category: 'ROS 2', level: 'Advanced', board: 'Raspberry Pi 4 + robot car', lang: 'Python', arena: 'maze',
    summary: 'Nav2-lite (map_server, planner, controller) serves the nav2_msgs/NavigateToPose action. The node sends four waypoints in turn and logs feedback and results.',
    tryIt: 'Press Run and open the Play area: the green line is the planned /plan path. Use ⚑ Nav2 goal in the ROS 2 tab to click your own goal.',
    make: () => rosBench('ROS 2: Nav2 waypoint patrol', 'robot-car', { style: 'smart4wd', drive: '2wd', line: 0, sonar: false, lidar: true, rosNav: 'map' }, NAV2),
  },
  {
    id: 'ros-slam', title: 'ROS 2: SLAM mapping + navigation', category: 'ROS 2', level: 'Advanced', board: 'Raspberry Pi 4 + robot car', lang: 'Python', arena: 'maze',
    summary: 'Online SLAM builds nav_msgs/OccupancyGrid /map from /scan while Nav2-lite drives to a goal through the unknown maze. A latched (transient local) subscription receives the map.',
    tryIt: 'Press Run, open the Play area, then ROS 2 › Topics › /map to watch the map grow.',
    make: () => rosBench('ROS 2: SLAM mapping + navigation', 'robot-car', { style: 'smart4wd', drive: '2wd', line: 0, sonar: false, lidar: true, rosNav: 'slam' }, SLAM),
  },
  {
    id: 'ros-arm', title: 'ROS 2: arm joint trajectories', category: 'ROS 2', level: 'Intermediate', board: 'Raspberry Pi 4 + robot arm', lang: 'Python', arena: 'warehouse',
    summary: 'trajectory_msgs/JointTrajectory on /joint_trajectory moves the 4-DOF arm through poses; sensor_msgs/JointState on /joint_states reports the joint angles in radians.',
    tryIt: 'Press Run and open the Play area (Warehouse). ros2 topic echo /joint_states shows the joints.',
    make: () => rosBench('ROS 2: arm joint trajectories', 'robot-arm', { style: 'desk4', dof: 4 }, ARM),
  },
];

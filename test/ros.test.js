// ROS 2 on the bench: rclpy nodes (subclassing Node), topics with QoS, timers, services, parameters, actions and
// TF, on the simulated graph, from real Python ROS 2 programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PyInterpreter, builtin, nv, fl } from '../src/lang/python.js';
import { RosGraph } from '../src/sim/ros/graph.ts';
import { makeRclpy } from '../src/sim/ros/rclpy.js';
import { interfaceText } from '../src/sim/ros/msgs.ts';

function rosBench() {
  const clock = { t: 0 };
  const graph = new RosGraph(() => clock.t);
  const progs = [];
  const add = (src, name = 'pi') => {
    const p = { out: '', wake: 0 };
    let interp = null;
    const sim = { get t() { return clock.t; }, ros: graph, board: () => ({ id: name }), consoleOut: (s) => { p.out += s; } };
    const pyClass = (n, f, attrs = {}) => { const fn = builtin(n, (...a) => f(...a)); fn.pyClass = true; Object.assign(fn, attrs); return fn; };
    const kw = (k, name2, pos, d) => (k?.has(name2) ? k.get(name2) : pos !== undefined ? pos : d);
    const num = (x, d = 0) => (x === undefined || x === null ? d : nv(x));
    const call = function* (fn, args = []) { if (fn != null) return yield* interp.call(fn, args); return null; };
    const sleepMs = function* (ms) { yield { delay: ms }; };
    const r = makeRclpy(sim, { pyClass, call, sleepMs, kw, num, interp: () => interp });
    interp = new PyInterpreter(src, { modules: { ...r.modules, math: { pi: fl(Math.PI) }, time: { sleep: function* ([s]) { yield { delay: nv(s) * 1000 }; } } }, print: (s) => { p.out += s; } });
    p.gen = interp.run();
    progs.push(p);
    return p;
  };
  const run = (ms) => {
    const end = clock.t + ms;
    while (clock.t < end) {
      clock.t += 0.5;
      graph.pump();
      for (const p of progs) for (let n = 0; n < 20000 && p.wake <= clock.t; n++) { const x = p.gen.next(); if (x.done) { p.wake = Infinity; break; } if (x.value?.delay) { p.wake = clock.t + x.value.delay; break; } }
    }
  };
  return { add, run, graph };
}

test('talker / listener: Node subclass, timer, publisher, subscription, logging', () => {
  const B = rosBench();
  const talker = B.add(`import rclpy
from rclpy.node import Node
from std_msgs.msg import String

class Talker(Node):
    def __init__(self):
        super().__init__('talker')
        self.pub = self.create_publisher(String, 'chatter', 10)
        self.i = 0
        self.create_timer(0.5, self.tick)
    def tick(self):
        msg = String()
        msg.data = 'Hello World: %d' % self.i
        self.pub.publish(msg)
        self.get_logger().info('Publishing: "%s"' % msg.data)
        self.i += 1

rclpy.init()
rclpy.spin(Talker())
`);
  const listener = B.add(`import rclpy
from rclpy.node import Node
from std_msgs.msg import String

class Listener(Node):
    def __init__(self):
        super().__init__('listener')
        self.create_subscription(String, 'chatter', self.cb, 10)
    def cb(self, msg):
        self.get_logger().info('I heard: "%s"' % msg.data)

rclpy.init()
node = Listener()
rclpy.spin(node)
`);
  B.run(2600);
  assert.match(talker.out, /\[INFO\] \[\d+\.\d{9}\] \[talker\]: Publishing: "Hello World: 0"/);
  assert.match(listener.out, /\[listener\]: I heard: "Hello World: 4"/);
  assert.deepEqual([...B.graph.nodes.keys()].sort(), ['/listener', '/talker']);
  assert.equal(B.graph.topicNames().find(([n]) => n === '/chatter')[1], 'std_msgs/msg/String');
  assert.ok(B.graph.hz('/chatter') > 1.8 && B.graph.hz('/chatter') < 2.2);
});

test('service + client future, parameters, Twist message fields', () => {
  const B = rosBench();
  B.add(`import rclpy
from rclpy.node import Node
from example_interfaces.srv import AddTwoInts

class Server(Node):
    def __init__(self):
        super().__init__('adder')
        self.create_service(AddTwoInts, 'add_two_ints', self.add)
    def add(self, request, response):
        response.sum = request.a + request.b
        return response

rclpy.init()
rclpy.spin(Server())
`);
  const c = B.add(`import rclpy
from rclpy.node import Node
from example_interfaces.srv import AddTwoInts
from geometry_msgs.msg import Twist

rclpy.init()
node = rclpy.create_node('client')
node.declare_parameter('speed', 0.25)
speed = node.get_parameter('speed').value
cli = node.create_client(AddTwoInts, 'add_two_ints')
while not cli.wait_for_service(timeout_sec=1.0):
    print('waiting')
req = AddTwoInts.Request()
req.a = 2
req.b = 40
future = cli.call_async(req)
rclpy.spin_until_future_complete(node, future)
print('sum', future.result().sum)
t = Twist()
t.linear.x = speed
t.angular.z = -0.5
print(t.linear.x, t.angular.z, t.linear.y)
print(repr(t)[:60])
`);
  B.run(500);
  assert.match(c.out, /sum 42\n0\.25 -0\.5 0\.0\n/);
  assert.match(c.out, /geometry_msgs\.msg\.Twist\(linear=geometry_msgs/);
});

test('actions: goal, feedback, result (Fibonacci)', () => {
  const B = rosBench();
  B.add(`import rclpy, time
from rclpy.node import Node
from rclpy.action import ActionServer
from example_interfaces.action import Fibonacci

class FibServer(Node):
    def __init__(self):
        super().__init__('fibonacci_server')
        ActionServer(self, Fibonacci, 'fibonacci', self.execute)
    def execute(self, goal_handle):
        fb = Fibonacci.Feedback()
        fb.sequence = [0, 1]
        for i in range(1, goal_handle.request.order):
            fb.sequence.append(fb.sequence[i] + fb.sequence[i - 1])
            goal_handle.publish_feedback(fb)
            time.sleep(0.1)
        goal_handle.succeed()
        result = Fibonacci.Result()
        result.sequence = fb.sequence
        return result

rclpy.init()
rclpy.spin(FibServer())
`);
  const c = B.add(`import rclpy
from rclpy.node import Node
from rclpy.action import ActionClient
from example_interfaces.action import Fibonacci

rclpy.init()
node = Node('fib_client')
client = ActionClient(node, Fibonacci, 'fibonacci')
client.wait_for_server()
goal = Fibonacci.Goal()
goal.order = 6
n = [0]
def fb(msg):
    n[0] += 1
f = client.send_goal_async(goal, feedback_callback=fb)
rclpy.spin_until_future_complete(node, f)
handle = f.result()
print('accepted', handle.accepted)
r = handle.get_result_async()
rclpy.spin_until_future_complete(node, r)
print('result', r.result().result.sequence, 'status', r.result().status, 'feedback', n[0])
`);
  B.run(2000);
  assert.match(c.out, /accepted True\nresult \[0, 1, 1, 2, 3, 5, 8\] status 4 feedback 5\n/);
});

test('TF: static and dynamic transforms, lookup through the tree', () => {
  const B = rosBench();
  const c = B.add(`import rclpy, math
from rclpy.node import Node
from geometry_msgs.msg import TransformStamped
from tf2_ros import TransformBroadcaster, StaticTransformBroadcaster, Buffer, TransformListener
from tf_transformations import quaternion_from_euler

rclpy.init()
node = Node('tf_demo')
br = TransformBroadcaster(node)
sb = StaticTransformBroadcaster(node)
s = TransformStamped()
s.header.frame_id = 'base_link'
s.child_frame_id = 'laser'
s.transform.translation.x = 0.1
s.transform.rotation.w = 1.0
sb.sendTransform(s)
t = TransformStamped()
t.header.frame_id = 'odom'
t.child_frame_id = 'base_link'
t.transform.translation.x = 2.0
q = quaternion_from_euler(0, 0, math.pi / 2)
t.transform.rotation.x = q[0]
t.transform.rotation.y = q[1]
t.transform.rotation.z = q[2]
t.transform.rotation.w = q[3]
br.sendTransform(t)
buf = Buffer()
TransformListener(buf, node)
rclpy.spin_once(node, timeout_sec=0.1)
tr = buf.lookup_transform('odom', 'laser', rclpy.time.Time())
print(round(tr.transform.translation.x, 3), round(tr.transform.translation.y, 3))
try:
    buf.lookup_transform('map', 'laser', rclpy.time.Time())
except Exception as e:
    print('no map')
`);
  B.run(300);
  assert.equal(c.out.trim(), '2.0 0.1\nno map');
});

test('interface definitions', () => {
  assert.match(interfaceText('geometry_msgs/msg/Twist'), /geometry_msgs\/Vector3 linear\ngeometry_msgs\/Vector3 angular/);
  assert.match(interfaceText('example_interfaces/srv/AddTwoInts'), /int64 a\nint64 b\n---\nint64 sum/);
});

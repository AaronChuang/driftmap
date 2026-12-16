use super::proto::{Rpc, rpcs};
use super::text::{called, clients, registered, served};
use super::*;

const PROTOS: [&str; 3] = [
    r#"syntax = "proto3";
package fibon;
import "common.proto";
// rpc Commented (A) returns (B);
service BrainService {
  rpc SubmitTask (SubmitTaskRequest) returns (SubmitTaskResponse);
  /* rpc Hidden (A) returns (B); */
  rpc StreamEvents (stream Event) returns (stream Ack) { option deadline = "1"; }
}
message SubmitTaskRequest { string rpc = 1; }
"#,
    "package fibon;\nservice GatewayService { rpc RequestApproval (ApprovalRequest) returns (ApprovalResponse); }\n",
    "package fibon;\nservice WorkerService { rpc ControlDocker (DockerControlRequest) returns (DockerControlResponse); }\n",
];

fn all_rpcs() -> Vec<Rpc> {
    [
        "shared/brain_service.proto",
        "shared/gateway_service.proto",
        "shared/worker_service.proto",
    ]
    .iter()
    .zip(PROTOS)
    .flat_map(|(file, text)| rpcs(file, text))
    .collect()
}

#[test]
fn a_proto_file_declares_its_services_rpcs_under_its_package() {
    let found: Vec<String> = rpcs("brain.proto", PROTOS[0]).iter().map(Rpc::name).collect();
    assert_eq!(found, ["fibon.BrainService/SubmitTask", "fibon.BrainService/StreamEvents"]);
    let bare = &rpcs("api/bare.proto", "service Bare { rpc Ping (A) returns (B); }")[0];
    assert_eq!((bare.name(), bare.file.as_str()), ("Bare/Ping".to_owned(), "bare"));
}

#[test]
fn bases_clients_calls_and_registrations_are_read_from_code() {
    assert_eq!(served("BrainServiceServicer").as_deref(), Some("BrainService"));
    assert_eq!(
        served("GatewayServiceGrpcKt.GatewayServiceCoroutineImplBase").as_deref(),
        Some("GatewayService")
    );
    assert_eq!(served("fibon.v1.GatewayService").as_deref(), Some("GatewayService"));
    assert_eq!(served("Servicer"), None);
    let rpcs = all_rpcs();
    assert_eq!(
        clients("val stub = BrainServiceGrpcKt.BrainServiceCoroutineStub(channel)", &rpcs),
        BTreeSet::from(["BrainService"])
    );
    assert_eq!(
        clients("client = new fibonProto.WorkerService(addr)", &rpcs),
        BTreeSet::from(["WorkerService"])
    );
    assert!(clients("class BrainServiceServicer(base.BrainServiceServicer):", &rpcs).is_empty());
    assert_eq!(
        clients("brainService = grpcClient.withService<BrainService>()", &rpcs),
        BTreeSet::from(["BrainService"])
    );
    assert_eq!(
        clients("from app.proto import gateway_service_pb2", &rpcs),
        BTreeSet::from(["GatewayService"])
    );
    assert_eq!(
        called("stub.submitTask(request)\nlambda: stub . Other ()\nclient.Ping.bind(client)\nstub.field = 1"),
        BTreeSet::from(["submitTask".to_owned(), "Ping".to_owned()])
    );
    assert_eq!(
        registered(
            "server.addService(proto.WorkerService.service, {\n  ControlDocker: handleControlDocker,\n  'Run': this.run.bind(this),\n  Ping,\n})"
        ),
        [
            (
                "WorkerService".to_owned(),
                "ControlDocker".to_owned(),
                "handleControlDocker".to_owned()
            ),
            ("WorkerService".to_owned(), "Run".to_owned(), "run".to_owned()),
            ("WorkerService".to_owned(), "Ping".to_owned(), "Ping".to_owned()),
        ]
    );
}

/// A member whose code is lines `first` to `last` of `file`.
fn member(id: &str, label: &str, file: &str, first: u64, last: u64) -> Value {
    json!({"id": id, "kind": "member", "label": label, "data": {"memberKind": "method"}, "evidence": [
        {"kind": "declaration", "source": file, "location": {"line": first, "column": 1}},
        {"kind": "declaration-end", "source": file, "location": {"line": last, "column": 1}},
    ]})
}

fn contains(n: usize, ty: &str, member: &str) -> Value {
    json!({"id": format!("contains-{n}"), "kind": "contains", "from": ty, "to": member})
}

#[test]
fn calls_reach_the_servers_of_their_rpcs_across_languages() {
    let mut model = Model::default();
    model.code(
        &json!({"entities": [
            {"id": "py:T:pb.BrainServiceServicer", "kind": "type", "label": "BrainServiceServicer", "data": {}},
            {"id": "py:T:server.Brain", "kind": "type", "label": "Brain", "data": {}},
            member("py:M:server.Brain.SubmitTask", "SubmitTask", "brain/server.py", 2, 3),
            {"id": "py:T:client", "kind": "type", "label": "client", "data": {}},
            member("py:M:client.approve", "approve", "brain/client.py", 2, 3),
            member("py:M:client.dock", "dock", "brain/client.py", 4, 5),
            {"id": "kt:T:Gateway", "kind": "type", "label": "Gateway", "data": {"base": "GatewayServiceGrpcKt.GatewayServiceCoroutineImplBase"}},
            member("kt:M:Gateway.requestApproval", "requestApproval", "gateway/Gateway.kt", 2, 3),
            {"id": "kt:T:BrainClient", "kind": "type", "label": "BrainClient", "data": {}},
            member("kt:M:BrainClient.submitTask", "submitTask", "gateway/BrainClient.kt", 2, 3),
            {"id": "ts:T:server.ts", "kind": "type", "label": "server", "data": {}},
            member("ts:M:server.ts#start", "start", "worker/server.ts", 1, 3),
            member("ts:M:server.ts#handleControlDocker", "handleControlDocker", "worker/server.ts", 4, 5),
        ], "relationships": [
            {"id": "inherits-1", "kind": "inherits", "from": "py:T:server.Brain", "to": "py:T:pb.BrainServiceServicer"},
            contains(1, "py:T:server.Brain", "py:M:server.Brain.SubmitTask"),
            contains(2, "py:T:client", "py:M:client.approve"),
            contains(3, "py:T:client", "py:M:client.dock"),
            contains(4, "kt:T:Gateway", "kt:M:Gateway.requestApproval"),
            contains(5, "kt:T:BrainClient", "kt:M:BrainClient.submitTask"),
            contains(6, "ts:T:server.ts", "ts:M:server.ts#start"),
            contains(7, "ts:T:server.ts", "ts:M:server.ts#handleControlDocker"),
        ]}),
        "",
    );
    let sources = BTreeMap::from([
        (
            "brain/server.py".to_owned(),
            "class Brain(pb.BrainServiceServicer):\n    async def SubmitTask(self, request, context):\n        return Response()\n".to_owned(),
        ),
        (
            "brain/client.py".to_owned(),
            "stub = pb.GatewayServiceStub(channel); worker = pb.WorkerServiceStub(channel)\ndef approve():\n    return stub.RequestApproval(request)\ndef dock():\n    return worker.ControlDocker(request)\n".to_owned(),
        ),
        (
            "gateway/Gateway.kt".to_owned(),
            "class Gateway : GatewayServiceGrpcKt.GatewayServiceCoroutineImplBase() {\n    override suspend fun requestApproval(request: ApprovalRequest) =\n        approvals.request(request)\n}\n".to_owned(),
        ),
        (
            "gateway/BrainClient.kt".to_owned(),
            "class BrainClient(private val stub: BrainServiceGrpcKt.BrainServiceCoroutineStub) {\n    suspend fun submitTask(request: SubmitTaskRequest) =\n        stub.submitTask(request)\n}\n".to_owned(),
        ),
        (
            "worker/server.ts".to_owned(),
            "export function start() {\n  server.addService(proto.WorkerService.service, {ControlDocker: handleControlDocker})\n}\nfunction handleControlDocker(call, callback) {\n}\n".to_owned(),
        ),
    ]);
    assert_eq!(model.link_rpcs(&all_rpcs(), &sources), 3);
    let requests: BTreeSet<(&str, &str)> = model
        .relationships
        .values()
        .filter(|edge| edge["kind"] == "requests")
        .map(|edge| (edge["from"].as_str().unwrap(), edge["to"].as_str().unwrap()))
        .collect();
    assert_eq!(
        requests,
        BTreeSet::from([
            ("kt:M:BrainClient.submitTask", "py:M:server.Brain.SubmitTask"),
            ("py:M:client.approve", "kt:M:Gateway.requestApproval"),
            ("py:M:client.dock", "ts:M:server.ts#handleControlDocker"),
        ])
    );
    let handler = &model.entities["ts:M:server.ts#handleControlDocker"]["data"];
    assert_eq!(
        (&handler["entry"], &handler["rpc"]),
        (&json!("grpc"), &json!("fibon.WorkerService/ControlDocker"))
    );
    let external = &model.entities["py:M:client.approve:external:grpc:fibon.GatewayService/RequestApproval:0"];
    assert_eq!(
        external["data"],
        json!({"category": "grpc", "method": "RequestApproval", "target": "/fibon.GatewayService/RequestApproval"})
    );
    assert!(
        model.entities["kt:M:Gateway.requestApproval"]["data"]["entry"] == "grpc"
            && !model
                .entities
                .contains_key("kt:M:Gateway.requestApproval:external:grpc:fibon.GatewayService/RequestApproval:0"),
        "a server's own method of the RPC's name is no call of it"
    );
}

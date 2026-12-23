import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  Users,
  Plus,
  Link2,
  GitBranch,
  Search,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Trash2,
  X,
  Loader2,
} from "lucide-react";
import { supabase } from "./supabaseClient";

export default function App() {
  const [persons, setPersons] = useState([]);
  const [relationships, setRelationships] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [activeTab, setActiveTab] = useState("add"); // add | link | path
  const [selectedId, setSelectedId] = useState(null);

  // Canvas state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggingNode, setDraggingNode] = useState(null);
  const [isPanning, setIsPanning] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // Form states
  const [newName, setNewName] = useState("");
  const [newGender, setNewGender] = useState("male");
  const [newBirthYear, setNewBirthYear] = useState("");
  const [newHometown, setNewHometown] = useState("");

  const [relFrom, setRelFrom] = useState("");
  const [relTo, setRelTo] = useState("");
  const [relType, setRelType] = useState("parent");

  const [pathFrom, setPathFrom] = useState("");
  const [pathTo, setPathTo] = useState("");
  const [highlightedPath, setHighlightedPath] = useState({
    nodes: [],
    edges: [],
    text: "",
  });

  // 1. Tải dữ liệu từ Supabase khi mở trang
  const fetchFamilyData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [personsRes, relsRes] = await Promise.all([
        supabase.from("persons").select("*").order("created_at", { ascending: true }),
        supabase.from("relationships").select("*").order("created_at", { ascending: true }),
      ]);

      if (personsRes.error) throw personsRes.error;
      if (relsRes.error) throw relsRes.error;

      const loadedPersons = personsRes.data || [];
      setPersons(loadedPersons);
      setRelationships(relsRes.data || []);

      // Gán mặc định dropdown nếu có dữ liệu
      if (loadedPersons.length > 0) {
        setRelFrom((prev) => prev || loadedPersons[0].id);
        setPathFrom((prev) => prev || loadedPersons[0].id);
      }
      if (loadedPersons.length > 1) {
        setRelTo((prev) => prev || loadedPersons[1].id);
        setPathTo((prev) => prev || loadedPersons[1].id);
      }
    } catch (err) {
      setErrorMsg("Lỗi tải dữ liệu từ Supabase: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFamilyData();
  }, []);

  // Gợi ý trùng lặp khi gõ tên
  const duplicateSuggestions = useMemo(() => {
    const q = newName.trim().toLowerCase();
    if (q.length < 2) return [];
    return persons.filter((p) => p.full_name.toLowerCase().includes(q));
  }, [newName, persons]);

  const selectedPerson = persons.find((p) => p.id === selectedId);

  // 2. Thêm thành viên mới vào Supabase
  const handleAddPerson = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const payload = {
      full_name: newName.trim(),
      gender: newGender,
      birth_year: newBirthYear ? Number(newBirthYear) : null,
      hometown: newHometown.trim() || null,
      pos_x: Math.round(450 + Math.random() * 140 - 70),
      pos_y: Math.round(250 + Math.random() * 140 - 70),
    };

    const { data, error } = await supabase
      .from("persons")
      .insert([payload])
      .select()
      .single();

    if (error) {
      alert("Không thể thêm thành viên: " + error.message);
      return;
    }

    setPersons((prev) => [...prev, data]);
    setNewName("");
    setNewBirthYear("");
    setNewHometown("");
    setSelectedId(data.id);
    if (!relFrom) setRelFrom(data.id);
    if (!relTo && persons.length >= 1) setRelTo(data.id);
  };

  // 3. Nối quan hệ mới vào Supabase
  const handleAddRelationship = async (e) => {
    e.preventDefault();
    if (!relFrom || !relTo) return alert("Vui lòng chọn đủ 2 người.");
    if (relFrom === relTo) return alert("Không thể nối quan hệ với chính mình.");

    const { data, error } = await supabase
      .from("relationships")
      .insert([
        {
          from_person_id: relFrom,
          to_person_id: relTo,
          type: relType,
        },
      ])
      .select()
      .single();

    if (error) {
      alert("Không thể nối quan hệ: " + error.message);
      return;
    }

    setRelationships((prev) => [...prev, data]);
  };

  // 4. Xóa thành viên trên Supabase (relationships liên quan sẽ tự xóa theo ON DELETE CASCADE)
  const handleDeletePerson = async (id) => {
    if (!window.confirm("Bạn chắc chắn muốn xóa thành viên này và các liên kết liên quan?")) return;

    const { error } = await supabase.from("persons").delete().eq("id", id);
    if (error) {
      alert("Không thể xóa: " + error.message);
      return;
    }

    setPersons((prev) => prev.filter((p) => p.id !== id));
    setRelationships((prev) =>
      prev.filter((r) => r.from_person_id !== id && r.to_person_id !== id)
    );
    setSelectedId(null);
  };

  // 5. Lưu tọa độ node sau khi thả chuột
  const saveNodePosition = async (personId) => {
    const person = persons.find((p) => p.id === personId);
    if (!person) return;
    await supabase
      .from("persons")
      .update({
        pos_x: Math.round(person.pos_x),
        pos_y: Math.round(person.pos_y),
      })
      .eq("id", personId);
  };

  // Thuật toán BFS tìm đường đi ngắn nhất giữa 2 người
  const handleFindPath = () => {
    if (!pathFrom || !pathTo) return;
    if (pathFrom === pathTo) {
      setHighlightedPath({
        nodes: [pathFrom],
        edges: [],
        text: "Hai lựa chọn là cùng một người.",
      });
      return;
    }
    const adj = {};
    persons.forEach((p) => (adj[p.id] = []));
    relationships.forEach((r) => {
      if (r.type === "spouse") {
        adj[r.from_person_id]?.push({ to: r.to_person_id, edge: r.id, label: "vợ/chồng của" });
        adj[r.to_person_id]?.push({ to: r.from_person_id, edge: r.id, label: "vợ/chồng của" });
      } else {
        adj[r.from_person_id]?.push({ to: r.to_person_id, edge: r.id, label: "bố/mẹ của" });
        adj[r.to_person_id]?.push({ to: r.from_person_id, edge: r.id, label: "con của" });
      }
    });

    const queue = [{ id: pathFrom, nodes: [pathFrom], edges: [], steps: [] }];
    const visited = new Set([pathFrom]);

    while (queue.length > 0) {
      const curr = queue.shift();
      if (curr.id === pathTo) {
        setHighlightedPath({
          nodes: curr.nodes,
          edges: curr.edges,
          text: curr.steps.join(" → "),
        });
        return;
      }
      for (const next of adj[curr.id] || []) {
        if (!visited.has(next.to)) {
          visited.add(next.to);
          const fromName = persons.find((p) => p.id === curr.id)?.full_name;
          const toName = persons.find((p) => p.id === next.to)?.full_name;
          queue.push({
            id: next.to,
            nodes: [...curr.nodes, next.to],
            edges: [...curr.edges, next.edge],
            steps: [...curr.steps, `${fromName} (${next.label}) ${toName}`],
          });
        }
      }
    }
    setHighlightedPath({
      nodes: [],
      edges: [],
      text: "Không tìm thấy đường liên kết giữa 2 người này.",
    });
  };

  // Kéo thả node & nền
  const handleMouseMove = (e) => {
    if (draggingNode) {
      const dx = (e.clientX - dragStart.current.x) / zoom;
      const dy = (e.clientY - dragStart.current.y) / zoom;
      setPersons((prev) =>
        prev.map((p) =>
          p.id === draggingNode ? { ...p, pos_x: p.pos_x + dx, pos_y: p.pos_y + dy } : p
        )
      );
      dragStart.current = { x: e.clientX, y: e.clientY };
    } else if (isPanning) {
      const dx = e.clientX - dragStart.current.x;
      const dy = e.clientY - dragStart.current.y;
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      dragStart.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseUp = () => {
    if (draggingNode) {
      saveNodePosition(draggingNode);
    }
    setDraggingNode(null);
    setIsPanning(false);
  };

  return (
    <div className="flex h-screen bg-[#FAF7F2] text-[#3B261D] font-sans overflow-hidden">
      {/* Sidebar trái */}
      <aside className="w-80 bg-white border-r border-[#E6DAC8] flex flex-col shadow-sm z-10">
        <div className="p-4 border-b border-[#E6DAC8] bg-[#5C3D2E] text-white">
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-[#E8C56E]" />
            Mạng Lưới Gia Phả
          </h1>
          <p className="text-xs text-[#E8D5B5] mt-1">
            Đã kết nối Supabase ({persons.length} thành viên)
          </p>
        </div>

        <div className="flex border-b border-[#E6DAC8] text-xs font-medium">
          {[
            { id: "add", label: "Thêm người", icon: Plus },
            { id: "link", label: "Nối dây", icon: Link2 },
            { id: "path", label: "Tìm đường", icon: GitBranch },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-3 flex flex-col items-center gap-1 border-b-2 transition ${
                  activeTab === tab.id
                    ? "border-[#C89B3C] text-[#5C3D2E] bg-[#FAF7F2]"
                    : "border-transparent text-gray-500 hover:text-[#5C3D2E]"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg">
              {errorMsg}
            </div>
          )}

          {activeTab === "add" && (
            <form onSubmit={handleAddPerson} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Họ và tên *</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: Nguyễn Văn..."
                  className="w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:border-[#C89B3C]"
                  required
                />
              </div>

              {duplicateSuggestions.length > 0 && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs">
                  <p className="font-semibold text-amber-800 mb-1">Gợi ý hồ sơ có thể trùng:</p>
                  {duplicateSuggestions.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setSelectedId(s.id)}
                      className="block w-full text-left py-1 px-2 hover:bg-amber-100 rounded text-amber-900"
                    >
                      • {s.full_name} {s.birth_year ? `(${s.birth_year})` : ""}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Giới tính</label>
                  <select
                    value={newGender}
                    onChange={(e) => setNewGender(e.target.value)}
                    className="w-full px-2 py-2 text-sm border rounded-lg"
                  >
                    <option value="male">Nam</option>
                    <option value="female">Nữ</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Năm sinh</label>
                  <input
                    type="number"
                    value={newBirthYear}
                    onChange={(e) => setNewBirthYear(e.target.value)}
                    placeholder="1995"
                    className="w-full px-3 py-2 text-sm border rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Quê quán</label>
                <input
                  value={newHometown}
                  onChange={(e) => setNewHometown(e.target.value)}
                  placeholder="Việt Trì, Phú Thọ"
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#5C3D2E] text-white text-sm font-medium rounded-lg hover:bg-[#4A3024]"
              >
                + Lưu lên Supabase
              </button>
            </form>
          )}

          {activeTab === "link" && (
            <form onSubmit={handleAddRelationship} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Người thứ nhất</label>
                <select
                  value={relFrom}
                  onChange={(e) => setRelFrom(e.target.value)}
                  className="w-full px-2 py-2 text-sm border rounded-lg"
                >
                  {persons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Mối quan hệ</label>
                <select
                  value={relType}
                  onChange={(e) => setRelType(e.target.value)}
                  className="w-full px-2 py-2 text-sm border rounded-lg"
                >
                  <option value="parent">Là bố/mẹ của</option>
                  <option value="spouse">Là vợ/chồng của</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Người thứ hai</label>
                <select
                  value={relTo}
                  onChange={(e) => setRelTo(e.target.value)}
                  className="w-full px-2 py-2 text-sm border rounded-lg"
                >
                  {persons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-[#C89B3C] text-white text-sm font-medium rounded-lg hover:bg-[#B2872F]"
              >
                Nối quan hệ
              </button>
            </form>
          )}

          {activeTab === "path" && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Từ người</label>
                <select
                  value={pathFrom}
                  onChange={(e) => setPathFrom(e.target.value)}
                  className="w-full px-2 py-2 text-sm border rounded-lg"
                >
                  {persons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Đến người</label>
                <select
                  value={pathTo}
                  onChange={(e) => setPathTo(e.target.value)}
                  className="w-full px-2 py-2 text-sm border rounded-lg"
                >
                  {persons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={handleFindPath}
                className="w-full py-2.5 bg-[#5C3D2E] text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2"
              >
                <Search className="w-4 h-4" /> Tìm đường liên kết
              </button>
              {highlightedPath.text && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs leading-relaxed text-[#5C3D2E]">
                  <span className="font-bold block mb-1">Kết quả:</span>
                  {highlightedPath.text}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Vùng vẽ mạng lưới SVG */}
      <main
        className="flex-1 relative cursor-grab active:cursor-grabbing overflow-hidden"
        onMouseDown={(e) => {
          if (e.target.tagName === "svg" || e.target.tagName === "MAIN") {
            setIsPanning(true);
            dragStart.current = { x: e.clientX, y: e.clientY };
          }
        }}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        {loading && (
          <div className="absolute inset-0 bg-[#FAF7F2]/80 flex items-center justify-center z-30">
            <div className="flex items-center gap-2 text-sm font-medium text-[#5C3D2E]">
              <Loader2 className="w-5 h-5 animate-spin" /> Đang tải dữ liệu gia phả...
            </div>
          </div>
        )}

        <div className="absolute top-4 right-4 z-10 flex gap-2">
          <button
            onClick={() => setZoom((z) => Math.min(2, z + 0.15))}
            className="p-2 bg-white border rounded-lg shadow-sm hover:bg-gray-50"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
            className="p-2 bg-white border rounded-lg shadow-sm hover:bg-gray-50"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="p-2 bg-white border rounded-lg shadow-sm hover:bg-gray-50"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <svg className="w-full h-full">
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {relationships.map((r) => {
              const from = persons.find((p) => p.id === r.from_person_id);
              const to = persons.find((p) => p.id === r.to_person_id);
              if (!from || !to) return null;
              const isHighlighted = highlightedPath.edges.includes(r.id);
              return (
                <line
                  key={r.id}
                  x1={from.pos_x}
                  y1={from.pos_y}
                  x2={to.pos_x}
                  y2={to.pos_y}
                  stroke={
                    isHighlighted
                      ? "#D97706"
                      : r.type === "spouse"
                      ? "#C05621"
                      : "#8B6F5C"
                  }
                  strokeWidth={isHighlighted ? 4 : 2}
                  strokeDasharray={r.type === "spouse" ? "6,4" : "none"}
                />
              );
            })}

            {persons.map((p) => {
              const isHighlighted = highlightedPath.nodes.includes(p.id);
              const isSelected = selectedId === p.id;
              return (
                <g
                  key={p.id}
                  transform={`translate(${p.pos_x - 80}, ${p.pos_y - 30})`}
                  className="cursor-move"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDraggingNode(p.id);
                    setSelectedId(p.id);
                    dragStart.current = { x: e.clientX, y: e.clientY };
                  }}
                >
                  <rect
                    width="160"
                    height="60"
                    rx="10"
                    fill={isHighlighted ? "#FEF3C7" : "#FFFFFF"}
                    stroke={
                      isHighlighted
                        ? "#D97706"
                        : isSelected
                        ? "#5C3D2E"
                        : p.gender === "male"
                        ? "#3B82F6"
                        : "#EC4899"
                    }
                    strokeWidth={isHighlighted || isSelected ? 3 : 1.5}
                  />
                  <text
                    x="80"
                    y="25"
                    textAnchor="middle"
                    className="text-xs font-bold fill-[#3B261D]"
                  >
                    {p.full_name}
                  </text>
                  <text
                    x="80"
                    y="44"
                    textAnchor="middle"
                    className="text-[11px] fill-gray-500"
                  >
                    {p.birth_year ? `Sinh: ${p.birth_year}` : "Chưa rõ năm sinh"}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {selectedPerson && (
          <div className="absolute bottom-4 right-4 w-72 bg-white border border-[#E6DAC8] rounded-xl shadow-lg p-4 z-20">
            <div className="flex justify-between items-start mb-2">
              <div>
                <h3 className="font-bold text-[#5C3D2E]">{selectedPerson.full_name}</h3>
                <p className="text-xs text-gray-500">
                  {selectedPerson.gender === "male" ? "Nam" : "Nữ"}{" "}
                  {selectedPerson.birth_year ? `• ${selectedPerson.birth_year}` : ""}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600 mb-3">
              Quê quán: {selectedPerson.hometown || "Chưa cập nhật"}
            </p>
            <button
              onClick={() => handleDeletePerson(selectedPerson.id)}
              className="w-full py-1.5 text-xs text-red-600 bg-red-50 hover:bg-red-100 rounded-lg flex items-center justify-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Xóa thành viên này
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
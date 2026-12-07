# Builds a tiny shop project, runs the real guard on it and saves its outputs for render.py.
# Usage: GUARD=$PWD/dist/guard.mjs bash scripts/demo/make-outputs.sh && python3 scripts/demo/render.py  (run inside an empty folder)
set -e
rm -rf proj o*.txt && mkdir proj && cd proj && git init -q
echo '{"name":"shop","scripts":{"test":"node test.js"},"dependencies":{"next":"^15.1.0"}}' > package.json
mkdir -p lib node_modules && printf 'node_modules\n' > .gitignore
cat > lib/cart.js <<'EOF'
export function cartTotal(items) {
  const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
  const shipping = subtotal > 500000 ? 0 : 30000;
  const discount = Math.round(subtotal * 0.05);
  const vat = Math.round((subtotal - discount) * 0.08);
  const total = subtotal + shipping - discount + vat;
  return { subtotal, shipping, discount, vat, total };
}
EOF
echo 'console.log("ok")' > test.js
git add -A && git -c user.email=a@b.c -c user.name=t commit -qm init
node "$GUARD" install --tools=claude --lang=en >/dev/null
D=$PWD
h() { node .123456/guard.mjs hook claude "$1"; }
echo "{\"cwd\":\"$D\",\"session_id\":\"d\",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"rm -rf src && git push --force\"}}" | h PreToolUse > /dev/null 2> ../o1.txt || true
mkdir -p app/checkout
{ sed 's/cartTotal/checkoutTotal/' lib/cart.js; echo 'export const findOrder = (db, req) => db.query("SELECT * FROM orders WHERE id = " + req.query.id);'; } > app/checkout/total.js
echo "{\"cwd\":\"$D\",\"session_id\":\"d\",\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$D/app/checkout/total.js\"}}" | h PostToolUse > ../o2.txt
echo 'console.log("FAIL checkout total: expected 475000, got 505000"); process.exit(1)' > test.js
echo "{\"cwd\":\"$D\",\"session_id\":\"d\",\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$D/test.js\"}}" | h PostToolUse >/dev/null
echo "{\"cwd\":\"$D\",\"session_id\":\"d\"}" | h Stop > ../o3.txt

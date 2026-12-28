// الترجمة التلقائية وإضافات المتصفح بتنقل عناصر الصفحة من مكانها (بتلفّها جوه <font>)، فلما React ييجي يشيل عنصر
// أو يحط قبله ما بيلاقيهوش مكانه، ويقع بـ "removeChild ... not a child of this node" واللعبة كلها تقف.
// الصفحة مكتوب عليها "ما تترجمش" (index.html)، وده للي بيترجم بالعافية: نشتغل على العنصر مكان ما راح.
export function installDomGuard(): void {
  const remove = Node.prototype.removeChild
  const insert = Node.prototype.insertBefore

  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    const at = child?.parentNode
    // null = اتشال أصلًا
    if (child instanceof Node && at !== this) return at ? (remove.call(at, child) as T) : child
    return remove.call(this, child) as T
  }

  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, before: Node | null): T {
    if (!before || before.parentNode === this) return insert.call(this, node, before) as T
    // اتلفّ جوه عنصر تاني: نحط قبل اللي لفّه. ولو مش هنا خالص: في الآخر
    let up: Node | null = this.contains(before) ? before : null
    while (up && up.parentNode !== this) up = up.parentNode
    return insert.call(this, node, up) as T
  }
}

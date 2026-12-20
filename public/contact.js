const form = document.querySelector("#contact-form");

form.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(form);
  const subject = encodeURIComponent(data.get("subject"));
  const body = encodeURIComponent(`Name: ${data.get("name")}\nEmail: ${data.get("email")}\n\nMessage:\n${data.get("message")}`);
  window.location.href = `mailto:ritvikgrandhi956@gmail.com?subject=${subject}&body=${body}`;
});

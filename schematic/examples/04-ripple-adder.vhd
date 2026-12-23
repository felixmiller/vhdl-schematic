-- 4-bit ripple-carry adder
-- structural: four full adders, connected with for ... generate
library ieee;
use ieee.std_logic_1164.all;

entity full_adder is
  port (a, b, cin : in  std_logic;
        s, cout   : out std_logic);
end entity;

architecture rtl of full_adder is
begin
  s    <= a xor b xor cin;
  cout <= (a and b) or (cin and (a xor b));
end architecture;

library ieee;
use ieee.std_logic_1164.all;

entity ripple_adder is
  port (a, b : in  std_logic_vector(3 downto 0);
        cin  : in  std_logic;
        s    : out std_logic_vector(3 downto 0);
        cout : out std_logic);
end entity;

architecture structural of ripple_adder is
  signal c : std_logic_vector(4 downto 0);
begin
  c(0) <= cin;
  stage : for i in 0 to 3 generate
    fa : entity work.full_adder
      port map (a => a(i), b => b(i), cin => c(i), s => s(i), cout => c(i + 1));
  end generate;
  cout <= c(4);
end architecture;

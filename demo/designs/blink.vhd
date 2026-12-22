library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity blink is
  generic (bits : natural := 24);
  port (clk : in std_logic;
        led : out std_logic_vector(3 downto 0));
end entity;

architecture rtl of blink is
  signal cnt : unsigned(bits - 1 downto 0) := (others => '0');
begin
  process (clk)
  begin
    if rising_edge(clk) then
      cnt <= cnt + 1;
    end if;
  end process;
  led <= std_logic_vector(cnt(bits - 1 downto bits - 4));
end architecture;
